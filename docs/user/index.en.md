# User guide

You work with owncloud.online in the browser, with the desktop client, or
through mobile apps. The main areas are files, shares, deleted files, versions,
favorites, and external storage.

These pages describe the web interface of owncloud.online 11.1. With the
language *English (British English)*, a few labels use British spelling, such
as *Favourites*.

[The new design](redesign.en.md) shows what has changed compared with the
previous interface and where to find everything.

## Logging in

![owncloud.online login page with fields for username or email and password](../assets/screenshots/en/login.png)

1. Open the address of your instance in the browser.
2. Under *Username or email*, enter your username or email address.
3. Under *Password*, enter your password and click *Login*.
4. If two-factor authentication is turned on for your account, the next page
   asks for a code from your authenticator app. Enter the code and click
   *Verify*.

If the password was wrong and your instance allows password resets, the page
offers the link *Wrong password. Reset it?* After several failed attempts
from your connection, owncloud.online pauses logins for a short time: the page
shows *Login paused for a moment* and how long to wait. At that point, reset
your password instead of guessing again.

By default, the [start page](#startseite) opens after you log in. Your
administrator can set a different landing page.

## The interface {#oberflaeche}

The sidebar is on the left. The content is to its right, with the header and
its search field above it.

| Element | Purpose |
| --- | --- |
| *New* | at the top of the sidebar: upload files and create folders and, depending on the installed apps, other documents. See [Upload a file](files-sharing.en.md#datei-hochladen) |
| *Start* | the [start page](#startseite) |
| *All files* to *Deleted files* | the [file views](#dateien) |
| *Menu* | expands the other apps, such as *Activity*, *Calendar*, or *Gallery*; administrators also find the *Market* there. The apps you see depend on your instance |
| *Storage* | at the bottom of the sidebar: how much of your storage space is used |
| Your name | at the very bottom: the account menu with *Settings* and *Log out*. Administrators and group administrators also find *Users* there |
| Bell | at the top right: your notifications, for example about shares you need to accept or new announcements. The bell appears if the [Notifications](../plugins/apps/notifications.en.md) app is installed |

On narrow screens, the sidebar is collapsed; the menu icon at the top left
opens it. A bar at the bottom then holds *Start*, *All files*, *Shared with
you*, and *Deleted files*, and *New* floats as a button above that bar.

![File list on a narrow screen: the menu icon at the top, the bar with Start, All files, Shared with you, and Deleted files at the bottom, and the New button above it](../assets/screenshots/en/mobile.png)

## Start page {#startseite}

![Start page with tiles under Recently used, the sections Newly shared with you, Pinned, and My files, and the activity on the right](../assets/screenshots/en/start.png)

*Start* shows on one page what you have been working on:

| Section | Contents |
| --- | --- |
| *Recently used* | Tiles of the files you most recently opened or changed. The selection in the title switches to *Recently changed*, which counts changes only. owncloud.online remembers your choice for your account. Click a tile to open the file |
| *Newly shared with you* | The most recent shares with you. You can accept pending shares right there with *Accept Share*; *Shared with you* leads to the full list |
| *Pinned* | Up to eight of your favorites, that is, files and folders marked with the star |
| *My files* | The top level of your files, folders first, at most eight entries. *All files* opens the full view |
| *Activity* | On the right: what recently happened to your files. *All activities* opens the Activity app if it is installed |

Sections without content are left out. If a fixed storage quota is 90 percent
used or more, a note at the top shows the used space and links to *Deleted
files*. Files you drag onto the start page are uploaded to your top-level
folder.

## Files {#dateien}

![All files view with folders and files, size, and modification date; shared entries carry the Shared label, favorites a star](../assets/screenshots/en/files-list.png)

The file views are in the sidebar:

| View | Contents |
| --- | --- |
| *All files* | Your folders and files |
| *Favorites* | Files and folders you marked with the star |
| *Shared with you* | What others have shared with you |
| *Shared with others* | What you have shared with others |
| *Shared by link* | Your public links |
| *Tags* | Files filtered by tag |
| *External storage* | Mounted storage such as network drives |
| *Deleted files* | The trash bin |

[Files and sharing](files-sharing.en.md) explains how to upload files, create
folders, use the details sidebar and the keyboard, and restore deleted files.

## Sharing

![Details sidebar on the Sharing tab: shares with Ben Weber and the Team group, with expiration date and permissions expanded for Ben Weber, and the public links below](../assets/screenshots/en/files-sharing-users.png)

Click the share icon in a row of the file list to open the details sidebar on
the right with the *Sharing* tab. It offers two options, one below the other:

* **People and groups**: type a name into the field at the top, labeled for
  example *Share with users, groups or federated users* depending on the
  setup, take over the suggestion, and set the permissions for each share, for
  example *can edit* and *can share*.
* **Public Links**: for recipients without an account. You can protect a link
  with a password and an expiration date and restrict it to read-only access
  or to uploads.

Existing shares are listed in the same view, where you can change or remove
them. For step-by-step instructions, see
[Share with people and groups](files-sharing.en.md#freigabe-erstellen) and
[Public links](files-sharing.en.md#oeffentlicher-link).

## Personal settings

![Personal settings, Profile: profile picture, full name, email address, username, and groups](../assets/screenshots/en/personal-general.png)

To open your personal settings, click your name at the bottom of the sidebar
and then *Settings*. The sections are listed on the left under *Personal*:

| Section | Contents |
| --- | --- |
| *Profile* | Profile picture, full name, email address, username, and your groups |
| *Security* | Password, sessions, app passwords and, if your instance offers it, two-factor authentication |
| *Sharing* | For example, whether shares with you are accepted without asking |
| *Storage* | Used storage space |
| *Language and region* | Language and time zone |
| *Additional* | Apps for computer and smartphone, the version, the *Show hidden files* checkbox, and the WebDAV address |

Whether further sections appear, such as *Notifications*, depends on the
installed apps. owncloud.online sends notifications and the password reset link
to your email address. Depending on how your instance is set up, some fields
may be locked, for example for accounts that come from a directory service.

## Security

To keep your account safe:

- Use a strong password that you don't use anywhere else.
- Set up two-factor authentication if your instance offers it.
- End old browser sessions.
- Check your public links regularly (the *Shared by link* view).

### Set up two-factor authentication

![Personal settings, Security: TOTP Second-factor Auth activated, with QR code and the Authentication code field](../assets/screenshots/en/personal-2fa.png)

You need an authenticator app on your phone. Your instance must also have the
app for two-factor authentication installed.

1. Open *Settings → Security*.
2. Under *TOTP Second-factor Auth*, select *Activate TOTP*.
3. Scan the QR code with your authenticator app, or type the TOTP secret shown
   on the page into the app.
4. Enter the code from the app in the *Authentication code* field and click
   *Verify*.

The second factor is active only after you verify a code. If the clock on your
phone is off by more than a minute or two, the codes won't match.

From then on, programs that log in with a username and password need an app
password. The desktop client doesn't, because it logs in through the browser.

### Sessions and app passwords

![Personal settings, Security: app passwords with two connected apps, the field for a new app passcode, and the sessions below](../assets/screenshots/en/personal-security.png)

*Settings → Security* also has these sections:

| Section | Purpose |
| --- | --- |
| *OAuth 2.0 → Authorized Applications* | Programs you connected by logging in through the browser, such as the desktop client. The trash icon revokes access. This section appears only if the OAuth2 app is enabled. |
| *Sessions* | Browsers and clients currently logged in to your account. The trash icon ends a session. |
| *App passwords / tokens* | Separate passwords for individual programs. A deleted app password stops working. |

[Two-factor authentication and app passwords](desktop-client.en.md#zwei-faktor-und-app-passwoerter)
explains when you need an app password and how to create one.
