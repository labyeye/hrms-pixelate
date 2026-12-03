import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { C } from '../../theme';

/** Today's date in India, same as the server: YYYY-MM-DD */
export const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export default function DateRow({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const isToday = date === today();
  return (
    <View style={styles.row}>
      <TouchableOpacity onPress={() => onChange(addDays(date, -1))} style={styles.btn} accessibilityLabel="Previous day">
        <ChevronLeft size={22} color={C.black} />
      </TouchableOpacity>
      <Text style={styles.text}>{isToday ? 'Today' : new Date(`${date}T12:00:00`).toDateString()}</Text>
      <TouchableOpacity
        onPress={() => onChange(addDays(date, 1))}
        disabled={isToday}
        style={[styles.btn, isToday && styles.faded]}
        accessibilityLabel="Next day"
      >
        <ChevronRight size={22} color={C.black} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    backgroundColor: C.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  btn: { padding: 10 },
  faded: { opacity: 0.3 },
  text: { fontSize: 14, fontWeight: '600', color: C.black },
});
