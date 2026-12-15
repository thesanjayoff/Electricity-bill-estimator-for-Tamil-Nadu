import { APP_CONFIG } from '../config/app';

export interface ReminderEvent {
  id: string;
  title: string;
  dateIso: string;
  description: string;
  category: 'meter_reading' | 'bill_due' | 'threshold_alert';
}

function formatIcsDate(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, '');
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

export function generateIcsFeed(events: ReminderEvent[]): string {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${APP_CONFIG.name}//TN Electricity Estimator//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const ev of events) {
    const day = formatIcsDate(ev.dateIso);
    const dt = new Date(`${ev.dateIso.slice(0, 10)}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + 1);
    const nextDay = dt.toISOString().slice(0, 10).replace(/-/g, '');
    const portalHint =
      ev.category === 'bill_due'
        ? ` Pay only via official TNPDCL channel: ${APP_CONFIG.officialPortals.tnpdclQuickPay}`
        : '';

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@minkattanam.local`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${day}`);
    lines.push(`DTEND;VALUE=DATE:${nextDay}`);
    lines.push(`SUMMARY:${escapeIcsText(`${APP_CONFIG.name}: ${ev.title}`)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(`${ev.description}${portalHint}`)}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
