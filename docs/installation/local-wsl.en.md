# Local development with WSL

Local tests use Windows with WSL2.

## Check WSL2 {#wsl}

```powershell
wsl --set-default-version 2
wsl -l -v
```

Ubuntu must run with `VERSION 2`.

## Start the server {#starten}

```powershell
wsl --cd /mnt/c/git/owncloud.online php8.4 -S 127.0.0.1:8088 -t .
```

Browser:

```text
http://127.0.0.1:8088
```

## Local admin account {#admin}

Log in with the administrator account that you created when setting up your
local instance. Use a password of your own for it, even locally, and do not
reuse it anywhere else.

## Basic checks {#basischecks}

```powershell
curl http://127.0.0.1:8088/status.php
wsl bash -lc "cd /mnt/c/git/owncloud.online && php8.4 occ status"
wsl bash -lc "cd /mnt/c/git/owncloud.online && php8.4 occ app:list"
```
