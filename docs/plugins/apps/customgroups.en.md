# Custom Groups

!!! note "Available on the Marketplace"
    The app is listed on the Marketplace without an API key. App ID: `customgroups`. This page describes version 1.0.14.

With this app, users create their own groups, for example for a project or a team, and
share files with all members at once. The groups are only for sharing, not for granting
permissions. Administrators do not have to maintain central groups for this.

## Requirements

| Component | Requirement |
| --- | --- |
| owncloud.online | 11.1 or later |
| PHP | 8.4 |

The app needs no other services. Notifications about new memberships appear when the
`notifications` app is enabled.

## Installation

Open **Market** under **Menu** in the sidebar, go to the "Custom Groups" app, and install
it. On the command line:

```bash
sudo -u www-data php8.4 occ market:install customgroups
```

The command downloads the package and enables the app. If the app is already present but
disabled, run `sudo -u www-data php8.4 occ app:enable customgroups`.

## Configuration

Two switches are under *Settings → Admin → Sharing* in the "Custom Groups" section:

| Checkbox | Key | Default | Effect |
| --- | --- | --- | --- |
| "Only group admins are allowed to create custom groups" | `only_subadmin_can_create` | off | Only administrators and group admins create groups |
| "Allow creating multiple groups with the same name" | `allow_duplicate_names` | off | Several groups may have the same name, including the name of a group from user management or LDAP |

```bash
sudo -u www-data php8.4 occ config:app:set customgroups only_subadmin_can_create --value true
sudo -u www-data php8.4 occ config:app:set customgroups allow_duplicate_names --value true
```

If `allow_duplicate_names` is off, a new or renamed group must not have the same name as
another group, neither another custom group nor a group from user management or LDAP.
The comparison ignores upper and lower case, the kind and number of spaces, invisible
characters, and Unicode variants such as full width. Look-alike letters from other
scripts, for example a Cyrillic "а" instead of "a", are not detected. Existing groups stay
as they are.

If "Restrict users to only share with users in their groups" is enabled under
*Settings → Admin → Sharing*, people can only add accounts with whom they share at least
one group.

Two more settings are in `config/config.php`:

| Key | Effect |
| --- | --- |
| `customgroups.disallowed-groups` | Members of these groups do not see the "Custom Groups" card and cannot create groups, not even over WebDAV |
| `customgroups.disallow-admin-access-all` | With `true`, administrators only see groups they are members of and only change groups in which they are group owner |

```php
'customgroups.disallowed-groups' => ['external'],
'customgroups.disallow-admin-access-all' => true,
```

## Usage

Users manage their own groups under *Settings → Personal → Sharing* on the "Custom
Groups" card.

1. Type a name in "Group name" and click "Create group". The name is 2 to 64 characters
   long, does not start or end with whitespace or an invisible character, and contains no
   control characters and no characters that switch the reading direction. The page
   removes spaces at the start and end itself before saving.
2. Click the group. The member list opens on the right. In the "Add user to this group"
   field, search for accounts and add them. Only the accounts you pick from the list of
   suggestions are added; the Enter key only takes matching results. Only people who may
   add members can search, and the list shows at most 200 results.
3. When sharing, the group appears in the share dialog like any other group.

Whoever creates a group is its group owner. There are two roles:

| Role | May |
| --- | --- |
| "Member" | share with the group, see the member list, leave the group |
| "Group owner" | also add and remove members, rename and delete the group, change roles |

Every group needs at least one group owner. The last one cannot leave the group or give up
the role. Only its members see a group. Administrators see and change all groups as long
as `customgroups.disallow-admin-access-all` is not set.

### Members as CSV

In the member list, "Export as CSV" saves the members to a file, and "Import as CSV" adds
members from a file. Each line contains the user ID and the role, separated by a comma.
The role is `member` for members and `admin` for group owners:

```text
alice,admin
bob,member
```

Existing members are skipped during the import. Accounts that could not be added are
listed under "The following users were not imported". If the file contains no valid
line, the app reports an error.

## Limits and notes

* Custom groups apply to sharing only. That is why they do not appear in
  `occ group:list` and `occ user:list-groups`, even though they are real groups. Their IDs
  start with `customgroup_`.
* The server also checks the length and characters of a group name when a group is
  renamed and over WebDAV (`remote.php/dav/customgroups/`). There it rejects a name that
  is not allowed with status 422.
* Guest accounts of the [Guests](guests.en.md) app can be added as well. The list shows
  them as "Member (Guest)". Guests cannot create groups themselves.
* When the account of the last member is deleted, the group disappears and with it all
  shares with the group.
* Members receive a notification when someone adds or removes them or changes their role.
