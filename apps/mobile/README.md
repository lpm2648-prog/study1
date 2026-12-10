# Mission Carrier Mobile

Flutter client for the Mission Carrier website and API. Sign in with the same
role-specific institute account used on the website. Sessions are stored in
Android secure storage.

## Features

- Super Admin and Institute Admin: overview, branches, courses, batches,
  students, teachers, fee records, and audit logs.
- Branch Admin: branch batches, students, attendance, and fees.
- Teacher: batches, attendance, study material uploads, assignments and
  grading, exams with question import from text-based PDFs, Google Meet live
  class scheduling, and student questions.
- Student: learning materials, timetable, exams and results, assignment
  submissions, teacher Q&A, AI Tutor, and fees.
- Parent: linked-student overview, attendance, performance, and fees.
- Announcements, theme switching, and account sign-out.

Workspace records and supported actions use the same API as the website.
Super Admin and Institute Admin can generate student fee-statement PDFs from
the Finance tab.

## Run

Start the Mission Carrier API, then run these commands from `apps/mobile`:

```powershell
flutter pub get
flutter run
```

The Android emulator uses `http://10.0.2.2:3000/api` by default. For a physical
device, open **Connection settings** on the sign-in screen and enter the
computer's reachable API address, for example
`http://192.168.1.20:3000/api`. The API server must be reachable from the
device. For release builds, configure an HTTPS endpoint:

```powershell
flutter build apk --release --dart-define=HIGHSTUDY_API_URL=https://your-host.example/api
```

## Validation

```powershell
flutter analyze
flutter build apk --debug
```
