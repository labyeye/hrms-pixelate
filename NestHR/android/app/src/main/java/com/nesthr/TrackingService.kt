package com.nesthr

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.location.Location
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Points wait here (on disk) until the server has them. */
class PointStore private constructor(ctx: Context) : SQLiteOpenHelper(ctx, "tracking.db", null, 1) {
  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL("CREATE TABLE q (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)")
  }

  override fun onUpgrade(db: SQLiteDatabase, from: Int, to: Int) {}

  fun add(body: JSONObject) {
    writableDatabase.insert("q", null, ContentValues().apply { put("body", body.toString()) })
    writableDatabase.execSQL("DELETE FROM q WHERE id <= (SELECT MAX(id) FROM q) - 20000")
  }

  fun oldest(limit: Int): Pair<Long, JSONArray> {
    var last = 0L
    val out = JSONArray()
    readableDatabase.rawQuery("SELECT id, body FROM q ORDER BY id LIMIT $limit", null).use {
      while (it.moveToNext()) {
        last = it.getLong(0)
        out.put(JSONObject(it.getString(1)))
      }
    }
    return last to out
  }

  fun removeUpTo(id: Long) {
    writableDatabase.delete("q", "id <= ?", arrayOf(id.toString()))
  }

  fun clear() {
    writableDatabase.delete("q", null, null)
  }

  companion object {
    @Volatile private var one: PointStore? = null
    fun get(ctx: Context) = one ?: synchronized(this) { one ?: PointStore(ctx.applicationContext).also { one = it } }
  }
}

/** Server address and login token for uploads. The token is encrypted with an Android Keystore key. */
object TrackingConfig {
  private const val ALIAS = "nesthr_tracking"
  private fun prefs(c: Context) = c.getSharedPreferences("tracking", Context.MODE_PRIVATE)

  private fun key(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(
        KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .build()
      )
      generateKey()
    }
  }

  fun save(c: Context, url: String, token: String) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    val enc = cipher.iv + cipher.doFinal(token.toByteArray())
    prefs(c).edit().putString("url", url).putString("token", Base64.encodeToString(enc, Base64.NO_WRAP)).apply()
  }

  fun url(c: Context): String? = prefs(c).getString("url", null)

  fun token(c: Context): String? = try {
    val enc = Base64.decode(prefs(c).getString("token", null)!!, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, enc, 0, 12))
    String(cipher.doFinal(enc, 12, enc.size - 12))
  } catch (e: Exception) {
    null
  }

  /** When the shift's tracking began; 0 = not tracking. Survives a reboot. */
  fun since(c: Context) = prefs(c).getLong("since", 0L)
  fun setSince(c: Context, at: Long) = prefs(c).edit().putLong("since", at).apply()
  fun forget(c: Context) = prefs(c).edit().clear().apply()
}

/**
 * Foreground service that records the route while on duty. It does not need the React Native app,
 * so it keeps going after the app is swiped away.
 */
class TrackingService : Service() {
  private val client by lazy { LocationServices.getFusedLocationProviderClient(this) }
  private var worker: ScheduledExecutorService? = null
  private var wake: PowerManager.WakeLock? = null
  private var capturing = false
  private var stored: Location? = null

  private val onLocation = object : LocationCallback() {
    override fun onLocationResult(result: LocationResult) {
      // One bad fix must never kill the process: a crash here restarts the service and repeats every 5 s
      result.locations.forEach { try { record(it) } catch (e: Exception) {} }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val finishing = intent?.action == FINISH
    try {
      ServiceCompat.startForeground(
        this,
        92902,
        notification(if (finishing) "Uploading the rest of your route" else "Your location is shared with your company until you check out."),
        if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0,
      )
    } catch (e: Exception) {
      stopSelf() // permission removed, or the system refused a background start
      return START_NOT_STICKY
    }
    // The system restarts a killed sticky service with no intent: after check-out that must not resume tracking
    if (intent == null && TrackingConfig.since(this) == 0L) {
      stopSelf()
      return START_NOT_STICKY
    }
    if (finishing) {
      stopCapture()
      TrackingConfig.setSince(this, 0)
    } else {
      if (TrackingConfig.since(this) == 0L) TrackingConfig.setSince(this, System.currentTimeMillis())
      startCapture()
    }
    if (worker == null) {
      worker = Executors.newSingleThreadScheduledExecutor().also {
        it.scheduleWithFixedDelay(::tick, 2, 20, TimeUnit.SECONDS)
      }
    }
    return START_STICKY
  }

  @SuppressLint("MissingPermission", "WakelockTimeout")
  private fun startCapture() {
    if (capturing) return
    try {
      val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5_000L)
        .setMinUpdateIntervalMillis(5_000L)
        .build()
      client.requestLocationUpdates(request, onLocation, Looper.getMainLooper())
      capturing = true
      wake = getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nesthr:tracking")
        .apply { acquire(MAX_SHIFT_MS) }
    } catch (e: SecurityException) {
      stopSelf()
    }
  }

  private fun stopCapture() {
    if (capturing) client.removeLocationUpdates(onLocation)
    capturing = false
  }

  /** Keeps a point every ~12 m, and one a minute while standing still. */
  private fun record(l: Location) {
    val prev = stored
    val gap = if (prev == null) Long.MAX_VALUE else l.time - prev.time
    val good = l.hasAccuracy() && l.accuracy <= 50f
    val moved = prev == null || prev.distanceTo(l) >= 12f
    if (gap < 5_000 || !(gap >= 60_000 || (good && moved))) return
    stored = l
    val mocked = if (Build.VERSION.SDK_INT >= 31) l.isMock else @Suppress("DEPRECATION") l.isFromMockProvider
    val body = JSONObject()
      .put("latitude", l.latitude)
      .put("longitude", l.longitude)
      .put("recordedAt", timestamp(l.time))
      .put("mocked", mocked)
      .put("battery", getSystemService(BatteryManager::class.java).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY))
    if (l.hasAccuracy()) body.put("accuracy", l.accuracy.toDouble())
    if (l.hasSpeed()) body.put("speed", l.speed.toDouble())
    if (l.hasBearing()) body.put("heading", l.bearing.toDouble())
    PointStore.get(this).add(body)
  }

  private fun timestamp(ms: Long) =
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
      .apply { timeZone = TimeZone.getTimeZone("UTC") }
      .format(Date(ms))

  /** Every 20 s: send what is waiting, and stop when the shift is over. */
  private fun tick() {
    try {
      val since = TrackingConfig.since(this)
      if (since > 0 && System.currentTimeMillis() - since > MAX_SHIFT_MS) {
        TrackingConfig.setSince(this, 0)
        stopCapture()
      }
      val store = PointStore.get(this)
      var onDuty = true
      while (true) {
        val (last, points) = store.oldest(100)
        if (points.length() == 0) break
        val res = upload(points) ?: return // offline: try again on the next tick
        if (!res.optBoolean("trackingEnabled", true)) {
          end(discard = true)
          return
        }
        store.removeUpTo(last)
        onDuty = res.optBoolean("dutyActive", true)
      }
      // queue is empty: leave if checked out
      if (!onDuty || TrackingConfig.since(this) == 0L) end(discard = false)
    } catch (e: Exception) {
      // never let one bad tick end the schedule
    }
  }

  private fun upload(points: JSONArray): JSONObject? {
    val url = TrackingConfig.url(this) ?: return null
    val token = TrackingConfig.token(this) ?: return null
    val http = URL("$url/tracking/pings").openConnection() as HttpURLConnection
    return try {
      http.requestMethod = "POST"
      http.connectTimeout = 15_000
      http.readTimeout = 15_000
      http.doOutput = true
      http.setRequestProperty("Content-Type", "application/json")
      http.setRequestProperty("Authorization", "Bearer $token")
      http.outputStream.use { it.write(JSONObject().put("points", points).toString().toByteArray()) }
      when (http.responseCode) {
        in 200..299 -> JSONObject(http.inputStream.bufferedReader().readText())
        // signed out: stop, keep the points; the app restarts tracking with a new token after login
        401 -> {
          end(discard = false)
          null
        }
        else -> null
      }
    } catch (e: Exception) {
      null
    } finally {
      http.disconnect()
    }
  }

  private fun end(discard: Boolean) {
    TrackingConfig.setSince(this, 0)
    if (discard) PointStore.get(this).clear()
    stopSelf()
  }

  override fun onDestroy() {
    stopCapture()
    worker?.shutdown()
    worker = null
    wake?.let { if (it.isHeld) it.release() }
    super.onDestroy()
  }

  private fun notification(text: String): Notification {
    val channel = "tracking"
    if (Build.VERSION.SDK_INT >= 26) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(channel, "Live location", NotificationManager.IMPORTANCE_LOW)
      )
    }
    val open = PendingIntent.getActivity(
      this, 0, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE
    )
    return NotificationCompat.Builder(this, channel)
      .setContentTitle("On duty · sharing live location")
      .setContentText(text)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentIntent(open)
      .setOngoing(true)
      .build()
  }

  companion object {
    const val FINISH = "com.nesthr.tracking.FINISH"
    private const val MAX_SHIFT_MS = 18 * 3_600_000L
  }
}
