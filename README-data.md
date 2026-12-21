# Application data

The running application creates and updates the SQLite file `database.sqlite` in
this directory.

It contains user IDs, password hashes, registration dates, sessions, purchases,
site settings, and security logs. You can inspect it with the `sqlite3` CLI or a
SQLite desktop browser. Do not publish this directory or commit the live database
to a public repository.
