import {describe, expect, test} from 'vitest';
import {spuelmobilBookedDays} from './spuelmobilCalendar.server';

function ics(...events: Array<string>) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//test//EN',
    ...events.map((e, i) =>
      [
        'BEGIN:VEVENT',
        `UID:${i}`,
        'DTSTAMP:20261201T000000Z',
        e,
        'END:VEVENT',
      ].join('\r\n'),
    ),
    'END:VCALENDAR',
  ].join('\r\n');
}

describe('spuelmobilBookedDays', () => {
  test('all-day events block their days, end exclusive', () => {
    const cal = ics(
      'DTSTART;VALUE=DATE:20261205\r\nDTEND;VALUE=DATE:20261208\r\nSUMMARY:Spülmobil Kult',
    );
    expect(spuelmobilBookedDays(cal, '2026-12-01', '2027-12-01')).toEqual([
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
    ]);
  });

  test('timed events block every Berlin day they touch', () => {
    const cal = ics(
      // 29.7. 11:00 – 31.7. 14:00 Berlin.
      'DTSTART:20270729T090000Z\r\nDTEND:20270731T120000Z\r\nSUMMARY:Spülmobil Gymnasium',
      // 23:30 UTC is already the next day in Berlin; ends at Berlin midnight.
      'DTSTART:20270809T233000Z\r\nDTEND:20270810T220000Z\r\nSUMMARY:Spülmobil Nacht',
    );
    expect(spuelmobilBookedDays(cal, '2026-12-01', '2027-12-01')).toEqual([
      '2027-07-29',
      '2027-07-30',
      '2027-07-31',
      '2027-08-10',
    ]);
  });

  test('only events naming the Spülmobil, in any case or ü encoding', () => {
    const cal = ics(
      'DTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261211\r\nSUMMARY:Zelt Verleih',
      'DTSTART;VALUE=DATE:20261212\r\nDTEND;VALUE=DATE:20261213\r\nSUMMARY:Vermietung SPÜLMOBIL',
      `DTSTART;VALUE=DATE:20261214\r\nDTEND;VALUE=DATE:20261215\r\nSUMMARY:${'Spülmobil'.normalize('NFD')} Fest`,
    );
    expect(spuelmobilBookedDays(cal, '2026-12-01', '2027-12-01')).toEqual([
      '2026-12-12',
      '2026-12-14',
    ]);
  });

  test('keeps only days in the shown window', () => {
    const cal = ics(
      // Started before today, still running.
      'DTSTART;VALUE=DATE:20261128\r\nDTEND;VALUE=DATE:20261203\r\nSUMMARY:Spülmobil A',
      'DTSTART;VALUE=DATE:20271130\r\nDTEND;VALUE=DATE:20271203\r\nSUMMARY:Spülmobil B',
    );
    expect(spuelmobilBookedDays(cal, '2026-12-01', '2027-12-01')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2027-11-30',
    ]);
  });
});
