# Project workflow

- After completing and verifying requested changes, commit the task's changes without asking again and report the commit result. Push the current branch to its configured GitHub upstream only when the user explicitly requests it, and report the push result when performed.
- Use this repository as the source for the web and Windows LAN versions. Apply dashboard behavior changes to both versions and check both implementations when the affected code has web-specific and LAN-specific paths.
- When changing the dashboard, regenerate and verify both packages before committing. Build `netlify-deploy` and `netlify-deploy.zip` with `배포폴더_만들기.ps1` and `Compress-Archive`. Build the Windows LAN package `dashboard-server-windows.zip` with `scripts/build-server-package.ps1`.
- Keep secrets such as `.env` and generated deployment files for both versions out of Git.
