# Event templates

Payloads that work. Local clock time, no offset, plus an IANA `timeZone` on both ends.

## Google Calendar

Write to `gcal://@<accountId>/calendars/<calendar-id>/events` (calendar ids are URL-encoded, `you%40example.com`). Fields: `summary`, `description`, `location`, `start`, `end`. Leave out `attendees`.

Flight, cross time zone and overnight:

```json
{
  "summary": "Flight DL 4972 JFK-CDG",
  "description": "Confirmation: ABC123\nPassenger: A. Traveler\nCabin: Main\nOperated by: Air France\nSource email: https://mail.google.com/mail/u/0/#all/1a2b3c4d5e6f",
  "location": "John F. Kennedy International Airport (JFK)",
  "start": {"dateTime": "2026-12-19T18:25:00", "timeZone": "America/New_York"},
  "end": {"dateTime": "2026-12-20T07:55:00", "timeZone": "Europe/Paris"}
}
```

Hotel, all-day (end date is the check-out day, exclusive):

```json
{
  "summary": "Stay: Hotel Example",
  "description": "Confirmation: 62032694\nCheck-in after 3:00 PM, check-out by 11:00 AM\nSource email: https://mail.google.com/mail/u/0/#all/...",
  "location": "123 Example Street, San Diego, CA",
  "start": {"date": "2026-12-18"},
  "end": {"date": "2026-12-21"}
}
```

Restaurant, with an assumed end:

```json
{
  "summary": "Dinner: Example Trattoria (party of 6)",
  "description": "Confirmation: 2109917684\nTime is the reservation; end time assumed (90 min)\nSource email: https://mail.google.com/mail/u/0/#all/...",
  "location": "165 Example Street, New York, NY",
  "start": {"dateTime": "2026-12-09T18:30:00", "timeZone": "America/New_York"},
  "end": {"dateTime": "2026-12-09T20:00:00", "timeZone": "America/New_York"}
}
```

Appointment with only a date:

```json
{
  "summary": "Appliance service visit: Example Co",
  "description": "Service order: Y100599714\nTime not in the email, check the reminder sent 48 hours before\nSource email: https://mail.google.com/mail/u/0/#all/...",
  "start": {"date": "2026-12-04"},
  "end": {"date": "2026-12-05"}
}
```

HOLD, for an unpaid booking or a proposed time:

```json
{
  "summary": "HOLD: Private ski lessons (Alex)",
  "description": "Hold, not confirmed: deposit due immediately, balance due 6 Dec. Dates offered differ from the ones you asked for.\nSender: alex@example.com\nSource email: https://mail.google.com/mail/u/0/#all/...",
  "location": "Meeting point, ski school",
  "start": {"dateTime": "2026-12-28T09:00:00", "timeZone": "Europe/Paris"},
  "end": {"dateTime": "2026-12-28T13:00:00", "timeZone": "Europe/Paris"}
}
```

## Outlook Calendar

Write to `outlook-calendar://events` (default calendar) or `outlook-calendar://calendars/<calendar-id>/events`. Same shape, but the title field is `title`, and timed events need both `dateTime` and `timeZone` on start and end. Use Windows or IANA zone names the help accepts; run `help outlook-calendar://events` first. Never pass `attendees`: Outlook sends invitations to attendees. Set `showAs: "tentative"` on HOLD events as well as the `HOLD:` prefix.

```json
{
  "title": "Flight UA 1234 SFO-JFK",
  "description": "Confirmation: XYZ789\nSource email: <message link>",
  "location": "San Francisco International Airport (SFO)",
  "start": {"dateTime": "2026-12-22T07:00:00", "timeZone": "America/Los_Angeles"},
  "end": {"dateTime": "2026-12-22T15:35:00", "timeZone": "America/New_York"}
}
```
