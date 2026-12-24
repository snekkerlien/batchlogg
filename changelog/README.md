# Internal change history

This folder is an internal working log for maintainers. It is not part of the
Batchlogg website and is not connected to the public changelog, admin content
tools, or `data/changelog.json`.

## Entries

- Create one Markdown file per date, named `YYYY-MM-DD.md`.
- Filenames sort chronologically; read the latest dated entry first when
  updating this history.
- If you push multiple times on the same day, update the existing entry for that date
  instead of creating separate files like `YYYY-MM-DD-02.md` or `YYYY-MM-DD-03.md`.
  Append new changes to the existing dated file.
- Group notes by user-visible feature or behavior, not just by changed file.
  Mention required database migrations when relevant.

## Updating the log

When asked to record changes, inspect the current Git worktree and compare each
uncommitted feature with the latest entry in this folder. Record only changes
that are not already covered by the prior entry, including related files and
migrations. Do not treat every changed file as a new feature, and do not
duplicate already logged work. Keep these notes internal; never publish them
through the site changelog unless explicitly asked.

## Pushing to Git or Tauri

**Never use preview branches or deployments.** Do not push to them, trigger
them, or use preview URLs for testing or verification. Push website changes
only to the production `main` branch.

A Tauri release uses the production website and is triggered by pushing the
matching `desktop-v*` tag; it does not require a push to the `tauri` branch.
Batchlogg Connect is released the same way with its own `connect-v*` tag and its
own version number. Before tagging, set the new version in `package.json`,
`package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and
`src-tauri/Cargo.lock`. Connect has its own copies of these files in `connect/`.
Push the website first and wait until it is live, because a new Connect version
can need new API routes. Afterwards, check that both release workflows succeeded
and that the update feeds report the new versions.

Do not push any additional branch without verifying that it is a production
destination.

Whenever a task includes pushing changes to Git and/or publishing a Tauri
build, record the push in the dated internal log, even if the task does not
otherwise ask for a changelog entry. Note the date and time, which destination
was updated (Git, Tauri, or both), and the identifying commit, tag, or release
version when available.

Record the Git commit that was pushed as the baseline for the next update. On
future push or changelog tasks, compare the current worktree and commits with
that recorded baseline to identify changes made since the last push. If Git
and Tauri were updated at different times or to different revisions, record a
separate baseline for each destination. Do not claim a push succeeded unless
the command or release operation confirmed it.

After a requested push, also provide a public-facing changelog and a fitting title in the response
for the user to paste into the site's admin content form. Ask whether the
changes belong to a new version or an existing version, and which version
to use if it is not already clear. Include only changes that directly affect
site users since the relevant previous push baseline; exclude admin-related
changes and internal implementation details. Provide the Markdown body in a copyable
code block, using `###` headings and bullet lists; give the version, date, and
title separately when known. Do not invent a version or claim an unconfirmed
push succeeded. Do not publish the entry to the site unless explicitly asked.

If a second Git push is needed only to publish the push-log update, name its
commit exactly `Updated log push`.
