# SchoolERP

A server-rendered SchoolERP starter built with Node.js, Express, EJS, Bootstrap, and PostgreSQL. The current slice includes master-admin organization and institution setup, module assignment, institution administrator provisioning, and institution-scoped role/page access.

## Requirements

- Node.js 18 or newer
- PostgreSQL 15 or newer (Supabase PostgreSQL is supported)
- MySQL 8 or compatible only when migrating existing data

## Run locally

1. Copy `.env.example` to `.env` and set your PostgreSQL `DATABASE_URL`, a long `SESSION_SECRET`, `MASTER_ADMIN_PASSWORD`, and a persistent `PERSONAL_DATA_ENCRYPTION_KEY`.
   Generate the encryption key locally with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`; keep it private and do not regenerate it after storing staff data.
2. Install dependencies with `npm install`.
3. Initialize the PostgreSQL schema and seed the master account and starter modules/pages with `npm run db:init`.
4. Start the server with `npm run dev`, then open `http://localhost:3000`.

The master login ID is `masteradmin`; its password is the `MASTER_ADMIN_PASSWORD` value from `.env`. The originally requested `Pass@1234` can be used for a local demonstration, but use a unique strong password for any shared or deployed environment.

## Deploy to Vercel

- Deploy from the repository root; `api/index.js` is the serverless entry point and `vercel.json` routes application requests to it.
- Configure `DATABASE_URL`, `SESSION_SECRET`, and `PERSONAL_DATA_ENCRYPTION_KEY` in the Vercel project's environment variables for every environment you use. Copy the PostgreSQL connection URI from Supabase Dashboard → Connect; the Supabase project URL and API keys are not PostgreSQL connection details. Use Supabase's session pooler URI if direct connections are unavailable from Vercel. `MASTER_ADMIN_PASSWORD` is only needed when initializing a new database.
- The app uses Supabase PostgreSQL but currently retains its existing username/password login and PostgreSQL-backed session store. Supabase Auth integration is deferred until every account has a unique, deliverable email address; the current MySQL data contains accounts without candidate emails.
- To move existing records, stop writes to the MySQL app, set `DATABASE_URL` and the source `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, and `MYSQL_DATABASE` values, then run `npm run db:migrate:mysql` once. The migration refuses a non-empty PostgreSQL target, copies the application tables in dependency order, and preserves IDs. It migrates database rows, not local image files. Afterward, run `npm run db:init` to seed starter catalog data. Back up both databases first and compare the reported row counts before switching traffic.
- Vercel's function filesystem is temporary. This project writes uploaded logos and profile images to `/tmp` on Vercel, so uploads are not durable and may disappear between function instances. Use persistent object storage before relying on uploads in production.
- If a deployment still returns `FUNCTION_INVOCATION_FAILED`, check the deployment's Function Logs in Vercel; the error page's request ID alone does not identify the thrown exception.

When a master admin creates an institution, the app transactionally creates its `School Administrator` role and initial administrator. The initial institution login is `admin.<institution-code>` with password `admin@123`; change it before using the account outside a local demo.

## Tenant and page access model

- Institution-bound records carry both `organization_id` and `institution_id`.
- Institution users receive both IDs in the server-side session; institution routes verify the institution is active under that organization.
- Role lookups and role-page authorization match both tenant IDs. The new institution's default School Administrator role is granted core pages and the institution's selected module pages, and can be edited like other roles.
- `pages` is the menu/page catalog; `role_pages` associates available pages with roles. The sidebar derives its nested menu from these records.
- Institution users can create and edit roles and descriptions, then manage individual page access. Page choices and sidebar entries are limited to modules selected for that institution, plus the core Roles and Users pages.
- The Users page lists institution accounts and login IDs, including the main administrator account. Passwords are stored as hashes and masked; edit a user to reset one.
- Institution administrators can add users and assign an institution role. `npm run db:init` creates the PostgreSQL schema and seeds default meta data, modules, and pages.
- Roles can be marked **Is Parent** and assigned a **Landing Page** from their permitted pages. Parent roles can only receive Student Portal pages. On parent sign-in, the user selects a linked student card; their selection is validated against active, same-institution Parent Portal links and can be changed from the sidebar or top navigation.
- The Student Portal and Teacher Portal page catalogs are seeded under the Students and Teachers modules. Their menu entries appear only when the institution has the module enabled and the role has been granted those pages. Portal pages currently use the existing placeholder page workflow.
- Classes, sections, academic years, subjects, holidays, and meta data have institution-scoped list, search, pagination, add, and edit screens. Meta data values can be managed from the values dialog.
- Meta data groups are initialized per institution with Title, Gender, Category, Marital Status, Blood Group, Employee Category, Religion, Student Type, Admission Status, Fee Category, Admission Category, Community, Designation, Department, Employment Status, and Mode of Employment. Add institution-specific Religion values through the Religion group's values dialog.
- The Teachers screen supports searchable, filtered, paginated staff profiles; profile images; experience and education records; and optional staff login creation. Staff login passwords are hashed and role-scoped.
- The Students screen supports searchable, class/section-filtered student profiles; family and academic details; image uploads; and optional student/parent portal accounts. Student portal IDs reuse the Student ID. Parent accounts can be created or linked to an active parent account in the same institution.
- Student Aadhaar and staff Aadhaar, PAN, and bank details are encrypted with AES-256-GCM using `PERSONAL_DATA_ENCRYPTION_KEY`. Set the same persistent 64-character hexadecimal key in every application instance and retain a protected backup; losing or changing it makes existing encrypted values unreadable. Do not commit the key.
- `parents` and `student_parents` remain tenant-scoped foundations used to associate Parent Portal accounts with students; a standalone parent management screen and mobile APIs are not part of this slice.

## Notes

- Institution logos accept PNG, JPEG, or WebP up to 2 MB and are stored under `uploads/`.
- Staff images accept PNG, JPEG, or WebP up to 2 MB and are stored privately under `storage/staff-images/`.
- Student images accept PNG, JPEG, or WebP up to 2 MB and are stored privately under `storage/student-images/`.
- Bootstrap and Bootstrap Icons are loaded from jsDelivr.
- Configure HTTPS and a strong session secret before deployment. Review default credentials and upload storage for your production environment.
