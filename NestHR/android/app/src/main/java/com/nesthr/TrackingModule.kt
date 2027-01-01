package com.nesthr

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

private fun trackingIntent(ctx: Context, action: String? = null) =
  Intent(ctx, TrackingService::class.java).setAction(action)

private fun granted(ctx: Context, permission: String) =
  ContextCompat.checkSelfPermission(ctx, permission) == PackageManager.PERMISSION_GRANTED

/**
 * Called while the app is open, so a plain start is allowed. After startForegroundService() Android kills the
 * app if the service cannot go to the foreground; after startService() the service just stops.
 */
private fun run(ctx: Context, action: String? = null) = ctx.startService(trackingIntent(ctx, action))

/** JS side: NativeModules.NestTracking */
class TrackingModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "NestTracking"

  @ReactMethod
  fun start(url: String, token: String, promise: Promise) {
    try {
      TrackingConfig.save(ctx, url, token)
      run(ctx)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("tracking_start", e)
    }
  }

  /** discard = logout: drop everything. Otherwise (check-out) upload what is left, then stop. */
  @ReactMethod
  fun stop(discard: Boolean, promise: Promise) {
    try {
      if (discard) {
        ctx.stopService(Intent(ctx, TrackingService::class.java))
        PointStore.get(ctx).clear()
        TrackingConfig.forget(ctx)
      } else if (TrackingConfig.since(ctx) > 0) {
        run(ctx, TrackingService.FINISH)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("tracking_stop", e)
    }
  }

  @ReactMethod
  fun isBatteryRestricted(promise: Promise) {
    val power = ctx.getSystemService(PowerManager::class.java)
    promise.resolve(!power.isIgnoringBatteryOptimizations(ctx.packageName))
  }

  /** Opens the system list; asking for the exemption directly is restricted by Play policy. */
  @ReactMethod
  fun openBatterySettings() {
    ctx.startActivity(
      Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
  }
}

class TrackingPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(TrackingModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

/** Resumes tracking after a reboot or app update in the middle of a shift. */
class TrackingBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    if (TrackingConfig.since(context) == 0L) return
    // Without these Android refuses a location service started from the background, and kills the app for it
    if (!granted(context, Manifest.permission.ACCESS_FINE_LOCATION) &&
      !granted(context, Manifest.permission.ACCESS_COARSE_LOCATION)) return
    if (Build.VERSION.SDK_INT >= 29 && !granted(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION)) return
    try {
      ContextCompat.startForegroundService(context, trackingIntent(context))
    } catch (e: Exception) {
      // background start refused: tracking resumes when the app is opened
    }
  }
}
