# SmartScribe — Exam Assistance Platform

SmartScribe connects students who need a writer or reader during exams with qualified, admin-verified volunteers—including up to **3 ranked backups**, automatic re-matching on rejection/withdrawal, and accessible WCAG AA Bootstrap 5 UI.

## Tech Stack
- **Frontend**: HTML5, CSS3, Bootstrap 5, Vanilla JavaScript
- **Backend**: Node.js, Express.js, `express-session`, `bcrypt`, `multer`, `dotenv`
- **Database**: MySQL (`mysql2/promise`)

## Step-by-Step Setup & Run Instructions

1. **Install dependencies** (already done if `node_modules` exists):
   ```bash
   npm install
   ```

2. **Configure `.env`**:
   Copy `.env.example` to `.env` and fill in your local MySQL credentials:
   ```env
   PORT=3000
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=YOUR_MYSQL_PASSWORD
   DB_NAME=smartscribe
   SESSION_SECRET=change_this_to_a_long_random_secret
   ```

3. **Create database tables and sample data**:
   ```bash
   npm run seed
   ```
   This runs `database/schema.sql` and populates sample users, eligibility rules (**Maximum Volunteer Qualification** per student level), volunteer availability, requests, timeline events, private sample PDF proofs in `uploads/`, and an admin alert.

4. **Start the application**:
   ```bash
   npm start
   ```
   Open **http://localhost:3000** in Google Chrome.

## Test Logins (Created by Seed Script)

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| **Admin** | `admin@smartscribe.org` | `Admin@1234` | Verifications, Users, Manual Assign, Eligibility Rules |
| **Student** | `ananya@college.edu` | `Student@1234` | Has `SS-2027-0001` (Accepted), `SS-2027-0002` (Offered), `SS-2027-0003` (Completed) |
| **Student** | `rohan@college.edu` | `Student@1234` | Has `SS-2027-0004` (No Volunteer Found in Mumbai) |
| **Volunteer (Verified)** | `meera@volunteer.org` | `Volunteer@1234` | Postgraduate, English/Marathi/Hindi, Pune |
| **Volunteer (Verified)** | `karthik@volunteer.org` | `Volunteer@1234` | Graduate, STEM, English/Marathi, Pune |
| **Volunteer (Verified)** | `arjun@volunteer.org` | `Volunteer@1234` | Graduate, English/Hindi, Pune |
| **Volunteer (Verified)** | `kavita@volunteer.org` | `Volunteer@1234` | HSC, English/Marathi/Tamil, Pune |
| **Volunteer (Pending)** | `siddharth@volunteer.org` | `Volunteer@1234` | Pending proof review in Admin Verification queue |

## Key Features Implemented
- **Sequential Request IDs**: `SS-2027-0001`, `SS-2027-0002`, etc.
- **Validation & Guards**: Blocks past exam dates, duplicate active requests for the same student/date/session, and volunteer double-booking.
- **Eligibility Rules**: Admin sets the **Maximum Volunteer Qualification** per student level, plus proof, exact language, and STEM toggles.
- **Matching & Ranking**: Verified, available, eligible, unbooked volunteers ranked by **city → rating → completed exams**.
- **Backup System**: Up to 3 ranked backups per request; backup is confirmed only after accepting. On rejection, withdrawal, or removed availability, backups are rechecked and offered next—or Admin is alerted.
- **Security & Privacy**: `bcrypt` password hashing, parameterized MySQL queries (`?`), role-protected routes, private `uploads/` folder (PDF/JPG/PNG, max 2 MB), and contact details hidden until acceptance.
