# Files and sharing

All steps on this page take place in the web interface, in the file views. The
[user guide](index.en.md#oberflaeche) describes how the interface is laid out.

## Upload a file {#datei-hochladen}

![Open New menu at the top of the sidebar with Upload and Folder](../assets/screenshots/en/files-new-menu.png)

1. Open *All files* in the sidebar and go to the target folder.
2. Click *New* at the top of the sidebar and choose *Upload*.
3. Select one or more files.
4. Wait until the upload has finished. Until then, a panel shows the progress
   and the remaining time; you can cancel each file there.

You can also drag files from your computer's file manager into the file list,
several at a time. Where this works, *Drag files here to upload* appears above
the list.

*New* sits in the same place on the start page and in every file view. Where
nothing can be created, for example on the start page, in *Favorites*, in
*Deleted files*, or in a folder without write permission, the file goes to your
top-level folder. A message says so, for example *Uploaded to "All files"*,
and *Open* takes you there.

## Create a folder

1. Open the folder in which the new folder should be created.
2. Click *New* and choose *Folder*.
3. Enter the folder name. The suggested name is *New folder*.
4. Click *Create* or press Enter.

An empty folder also offers the buttons *Upload files* and *Create folder* for
this.

## The file list

Each row has up to five controls: the star for favorites, the checkbox for
selecting, the name, the share icon, and the *…* menu. Clicking the name opens
the file or folder. Clicking anywhere else in the row, for folders for example
on the size or date, shows it in the [details sidebar](#detailleiste). The *Shared* label next to the name marks
shared files and folders.

The *…* menu of a row holds more actions, including *Details*, *Download*,
*Rename*, *Move or copy*, and *Delete*. Before deleting, owncloud.online asks
for confirmation (*Move to the trash?*) and lists all affected files.

## The details sidebar {#detailleiste}

![Details sidebar of Office building.jpg with preview, size, and date, and the Sharing, Comments, and Versions tabs below](../assets/screenshots/en/files-details.png)

To the right of the list, the details sidebar shows a file with a preview, its
name, and details. It opens

* when you click the row outside the name,
* with *Details* in the row's *…* menu,
* with the row's share icon, which opens it on the *Sharing* tab right away.

Below that are the tabs:

| Tab | Contents |
| --- | --- |
| *Sharing* | Shares with people and groups, and public links; see [Share with people and groups](#freigabe-erstellen) |
| *Activity* | What happened to the file; the Activity app provides this tab. Without the app, *Comments* takes its place |
| *Versions* | Earlier states of the file; see [Restore an older version](#version-wiederherstellen) |

Further tabs, such as *Comments* next to *Activity*, or *Tags*, open from the
*More* button to the right of the tabs. The cross at the top right closes the
sidebar.

*Pin details* at the top left of the sidebar keeps it open: when you change
folders, after reloading, and on your next visit. A pinned sidebar always shows
a file, the first one in the list if nothing is selected. owncloud.online
remembers this for your account. It applies from a window width of 1280 pixels,
where the sidebar is a column of its own next to the list; in narrower windows
it lies on top of the list. Closing a pinned sidebar with the cross also unpins
it.

## Using the keyboard {#tastatur}

| Key | Effect |
| --- | --- |
| Tab, Shift+Tab | Through the controls of a row (star, checkbox, name, share, menu), then into the next or previous row |
| Down or Up arrow | To the name of the next or previous row, a quick way through long lists |
| Right or Left arrow | Through the controls of the row; from the last one on into the open details sidebar |
| Enter or Space on the name | Opens the file or folder |
| Escape in the details sidebar | Closes the sidebar, and the focus returns to the row. A pinned sidebar stays open; the focus goes back to the name of the row |

When the details sidebar is open next to the list, it shows the file whose name
has the focus. In the tab order, it comes right after that row: star, checkbox,
name, share, menu, details sidebar, next row. Shift+Tab goes the same way back.
Menus, renaming, and input fields in a row keep their own keys.

## Share with people and groups {#freigabe-erstellen}

![Sharing tab for Weekly meeting minutes.docx: shares with Ben Weber and the Team group, with expiration date and permissions expanded for Ben Weber](../assets/screenshots/en/files-sharing-users.png)

1. In the file list, click the share icon next to the folder or file. The
   details sidebar opens on the right with the *Sharing* tab, and the focus is
   in the field for people and groups.
2. Type the name of a person or group into the field. Depending on the setup,
   it is labeled for example *Share with users, groups or federated users*.
   Suggestions already appear when you click into the field or tab into it.
3. Click the match, or take it over with Enter or Tab. The share is created
   right away, with the permissions your administrator has set as the default.
4. Click the gear icon next to the name and set the permissions and the
   expiration date.

If the field is empty, Tab only closes the suggestions. Just tabbing through
the field therefore shares nothing.

| Setting | Effect |
| --- | --- |
| *can share* | The person can reshare the item with others. |
| *can edit* | The person can change the contents. For folders, *create*, *change*, and *delete* control the individual permissions; for files, there is only *change*. |
| *Expiration* | The share stays valid through this date. |

Apps can add more checkboxes, such as *SecureView (view only with watermark, no
download)* from the [Office](../plugins/apps/oco_office.en.md) app. The trash
icon next to the name removes the share.

Items that others share with you appear under *Shared with you*. If automatic
acceptance is turned off, new shares first show up there as *Pending* until you
choose *Accept Share* or *Decline Share*. The start page lists the most recent
shares under *Newly shared with you*, where you can accept pending ones
directly. Your administrator decides whether new shares are accepted without
asking; if you are given the choice, set it under *Settings → Sharing*.

## Public links {#oeffentlicher-link}

![Edit link share dialog for the Proposals folder: link name, permissions, password, and expiration date](../assets/screenshots/en/files-sharing-public-link.png)

A public link shares a file or folder with people who don't have an account.

1. Click the share icon next to the folder or file. The links are on the
   *Sharing* tab under the heading *Public Links*.
2. Click *Create public link*.
3. In the dialog, enter a name under *Link name*, choose the permissions, and
   set a *Password* and an *Expiration* date. *Generate password* fills in a
   random password; use *Copy password to clipboard* to keep it before you
   close the dialog.
4. Click *Share*. To change the link later, click the gear icon (*Edit*),
   adjust the settings, and click *Save*.
5. Copy the link with the *Copy to clipboard* icon and pass it on.

A folder can have several links, each with its own settings, for example one
for viewing and one for uploads. Small icons next to the name of a link show
whether it has a password and when it expires. These permissions are available
for folders:

| Option | Recipients can |
| --- | --- |
| *Download / View* | View and download contents |
| *Download / View / Upload* | View, download, and upload contents |
| *Download / View / Upload / Edit* | View, download, edit, delete, and upload contents |
| *Upload only (File Drop)* | Drop off files without seeing the contents of the folder |

For files, you get *Download / View* and, if allowed, *Download / View / Edit*.
Your administrator decides which options appear.

Use a password and an expiration date for public links. Without a password,
anyone who has the link can get to the contents, even if the link was
forwarded. Without an expiration date, the link stays valid until you delete
it. Your administrator can make both mandatory; if one is missing, the dialog
then shows *Password required* or *Expiration date is required*.

Recipients open the link in the browser, see the files without an account, and
download them with the *Download* button. If the link is password protected,
the page asks for the password first. With *Upload only (File Drop)*,
recipients only see the field *Click to select files or use drag & drop to
upload*.

![Public link page of the Proposals folder with three PDF files and the Download button](../assets/screenshots/en/public-link-page.png)

## Versions and deleted files

Deleted files go to the trash bin, the *Deleted files* view. If the Versions
app (`files_versions`) is enabled, you can restore earlier versions of changed
files. It is enabled by default, and so is the trash bin.

### Restore an older version {#version-wiederherstellen}

![Versions tab for Budget 2027.xlsx: the current version and two older versions](../assets/screenshots/en/files-versions.png)

1. Show the file in the details sidebar, for example with *Details* in the
   *…* menu.
2. Open the *Versions* tab. The top row, marked *current*, is the file as it is
   now.
3. Click the icon on the right of the version you want (*Restore*).

You don't lose the state you are replacing: owncloud.online saves it as a
version first. If you don't have enough space left for that, the file stays as
it is from 11.1.5 on, and you see an error message. Clicking the time of a
version downloads it without changing anything. You can only restore files you
are allowed to edit.

How many versions are kept depends on their age:

| Age of the version | What is kept |
| --- | --- |
| Up to 10 seconds | One version every 2 seconds |
| Up to 1 minute | One every 10 seconds |
| Up to 1 hour | One per minute |
| Up to 24 hours | One per hour |
| Up to 30 days | One per day |
| Older | One per week |

If your account has a storage quota, versions use at most half of the free
space. When space runs low, owncloud.online deletes older versions sooner. Your
administrator can set different retention times.

### Restore deleted files

![Deleted files view with three files, their original location, and the Restore action](../assets/screenshots/en/files-deleted.png)

1. Open *Deleted files* in the sidebar.
2. Click *Restore* next to the file. It goes back to its original folder.

*Delete permanently* in the *…* menu of a row removes a file right away;
*Empty trash* above the list empties the trash bin after asking for
confirmation. Files you delete in the desktop client or over WebDAV end up here
too.

Your administrator decides how long deleted files stay in the trash bin. If a
fixed period applies, the note above the list and the confirmation when
deleting state it. By default, there is no fixed period: deleted files stay
until storage runs low, and owncloud.online can then delete them permanently at
any time. Your administrator can also make certain files, such as very large
ones, skip the trash bin and get deleted right away.
