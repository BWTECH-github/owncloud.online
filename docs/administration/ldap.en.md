# Directory service (LDAP)

Connecting to LDAP or Active Directory is not a core feature but the app
`user_ldap` (origin: ownCloud GmbH, continued for owncloud.online on PHP 8.4 at
<https://github.com/BWTECH-github/user_ldap>). It registers a user backend and
a group backend with the server (`Application::registerBackends()`), fetches
accounts and groups from the directory, and checks logins directly against the
directory server. Passwords are not stored in owncloud.online. An account only
appears in the accounts table once it logs in or a sync runs.

## Enabling the app {#app-aktivieren}

```bash
sudo -u www-data php8.4 occ app:enable user_ldap
```

The app requires the PHP module `ldap` in `appinfo/info.xml`
(`<lib>ldap</lib>`). If it is missing, the settings page shows the warning
"The PHP LDAP module is not installed, the backend will not work"
(`templates/settings.php` checks `function_exists('ldap_connect')`). To check:

```bash
php8.4 -m | grep ldap
```

The user interface is under **Settings → Admin → User Authentication**
(`AdminPanel::getSectionID()` returns `authentication`).

The page has four wizard tabs, *Server*, *Users*, *Login Attributes*, and
*Groups* (`AdminPanel::getPanel()`), plus the two areas *Advanced* and
*Expert*.

## Multiple directories: configuration IDs {#konfigurations-ids}

Each connection is stored under its own prefix in `oc_appconfig` for the app
`user_ldap`. New prefixes are assigned consecutively as `s01`, `s02`, …
(`Helper::nextPossibleConfigurationPrefix()`). This ID is the argument
`configID` of the configuration commands `ldap:show-config`, `ldap:set-config`,
`ldap:test-config`, `ldap:create-empty-config`, and `ldap:delete-config`;
`ldap:search`, `ldap:check-user`, and `ldap:invalidate-cache` do not take it.

```bash
# create a new, empty configuration (ID assigned automatically or given)
sudo -u www-data php8.4 occ ldap:create-empty-config
sudo -u www-data php8.4 occ ldap:create-empty-config s02

# show the existing configurations
sudo -u www-data php8.4 occ ldap:show-config
```

Only configurations with `ldap_configuration_active = 1` are used for logins
and searches; `Connection::establishConnection()` silently skips all others.

## Connection and credentials {#verbindung}

*Server* tab. The key names in the table are the names that `ldap:set-config`
and `ldap:show-config` use (`Configuration::getConfigTranslationArray()`).

| Key | Label | Default | Meaning |
| --- | --- | --- | --- |
| `ldap_host` | Host | empty | host name; the protocol is optional, use `ldaps://` for SSL |
| `ldap_port` | Port | empty | port of the directory server |
| `ldap_dn` | User DN | empty | DN of the account used for the bind, for example `uid=agent,dc=example,dc=com` |
| `ldap_agent_password` | Password | empty | its password; for anonymous access, leave both DN and password empty |
| `ldap_base` | One Base DN per line | empty | search base, one per line |
| `ldap_tls` | Use StartTLS support | `0` | StartTLS on the existing connection |
| `ldap_turn_off_cert_check` | Turn off SSL certificate validation. | `0` | sets `LDAPTLS_REQCERT=never`, for testing only |
| `ldap_backup_host` | Backup (Replica) Host | empty | replica that takes over if the main server fails |
| `ldap_backup_port` | Backup (Replica) Port | empty | if empty, `ldap_port` is used |
| `ldap_override_main_server` | Disable Main Server | empty | connect to the backup host only |
| `ldap_network_timeout` | Network Timeout | `15` | seconds for all LDAP network operations |
| `ldap_cache_ttl` | Cache Time-To-Live | `600` | seconds; changing the value empties the cache |
| `ldap_configuration_active` | Configuration Active | `0` | if the value is `0`, the connection is skipped |

Three points that `Connection` corrects or complains about itself
(`doSoftValidation()` and `doCriticalValidation()`):

- If `ldap_host` starts with `ldaps://` and `ldap_tls` is set at the same time,
  StartTLS is turned off automatically and a log entry is written. The two do
  not work together.
- A user DN without a password, or the other way round, counts as a
  configuration error. For anonymous access, both fields must be empty.
- If `ldap_base_users` or `ldap_base_groups` is empty, `ldap_base` is used.

Setting and checking on the command line:

```bash
sudo -u www-data php8.4 occ ldap:set-config s01 ldap_host ldaps://dc01.example.org
sudo -u www-data php8.4 occ ldap:set-config s01 ldap_port 636
sudo -u www-data php8.4 occ ldap:set-config s01 ldap_dn "uid=agent,dc=example,dc=org"
sudo -u www-data php8.4 occ ldap:set-config s01 ldap_agent_password "secret"
sudo -u www-data php8.4 occ ldap:set-config s01 ldap_base "dc=example,dc=org"
sudo -u www-data php8.4 occ ldap:set-config s01 ldap_configuration_active 1

sudo -u www-data php8.4 occ ldap:test-config s01
```

`ldap:set-config` accepts both the database spelling (`ldap_host`) and the
internal spelling (`ldapHost`); `Configuration::setConfiguration()` checks both
namespaces. Unknown keys are dropped without an error message. Therefore,
check with `ldap:show-config` after every change.

`ldap:show-config` replaces the bind password with `***`. With
`--show-password`, it appears in plain text in the output; with
`--output=json_pretty`, the configuration is printed as JSON.

## User and group filters {#filter}

*Users* and *Groups* tabs. Both tabs work the same way: a selection of object
classes, a selection of groups, and below them the field *Edit LDAP Query* for
the raw filter.

| Key | Label | Meaning |
| --- | --- | --- |
| `ldap_userfilter_objectclass` | Only these object classes: | object classes for users, one per line |
| `ldap_userfilter_groups` | Only from these groups: | groups whose members get access |
| `ldap_userlist_filter` | Edit LDAP Query | complete user filter |
| `ldap_user_filter_mode` | – | remembers whether the filter was built by the wizard or by hand |
| `ldap_groupfilter_objectclass` | Only these object classes: | object classes for groups |
| `ldap_groupfilter_groups` | Only from these groups: | selection of individual groups by `cn` |
| `ldap_group_filter` | Edit LDAP Query | complete group filter |
| `ldap_group_filter_mode` | – | as above, for the group filter |

The wizard builds a filter from the selection fields
(`Wizard::composeLdapFilter()`): the object classes are combined with `|`
(or), the group memberships as well, and both blocks are combined with `&`
(and). If everything stays empty for the user filter, the result is
`(objectclass=*)`. The group filter has no such fallback; it then stays empty.
For selecting groups on the users tab, the server must support the attribute
`memberOf`.

For large directories, the wizard is the wrong way: it queries the server for
object classes and groups every time a tab is opened. For this, the *Server*
tab has the checkbox **Manually enter LDAP filters (recommended for large
directories)** (`ldap_experienced_admin`), which stops these queries.

You can check the result with the buttons *Verify settings and count users*
and *… and count groups*, or on the command line:

```bash
sudo -u www-data php8.4 occ ldap:search "doe"
sudo -u www-data php8.4 occ ldap:search "" --limit=50
sudo -u www-data php8.4 occ ldap:search "sales" --group
```

`ldap:search` searches all **active** configurations. For users, the command
prints "display name (internal ID)", for groups only the name. The default for
`--limit` is 15; `--offset` must be a multiple of `--limit`, otherwise the
command aborts with a message.

## Login filter {#anmeldefilter}

*Login Attributes* tab. It determines what a user can log in with.

| Key | Label | Default |
| --- | --- | --- |
| `ldap_loginfilter_username` | LDAP / AD Username: | `1` |
| `ldap_loginfilter_email` | LDAP / AD Email Address: | `0` |
| `ldap_loginfilter_attributes` | Other Attributes: | empty |
| `ldap_login_filter` | Edit LDAP Query | empty |
| `ldap_login_filter_mode` | – | `0` |

The wizard combines the user filter and the login part into
`(&<user filter><login part>)`. For the user name, it picks the first
available attribute from `uid`, `samaccountname`, `cn`; for the email address,
the result is `(|(mailPrimaryAddress=%uid)(mail=%uid))`
(`Wizard::composeLdapFilter()`, branch `LFILTER_LOGIN`).

When logging in, the placeholder `%uid` is replaced with the name entered
(`Access::fetchUsersByLoginName()`). **A login filter without `%uid` makes the
whole configuration invalid**: `Connection::doCriticalValidation()` rejects it
and writes "login filter does not contain %uid place holder" to the log.

The hint next to the checkbox *LDAP / AD Email Address* warns about a common
misconception: **turning off** login by email address here only works together
with the strict login check, because otherwise the server also searches by the
email address in the accounts table. This setting is in `config/config.php`:

```php
'strict_login_enforced' => true,
```

With it, only the login name typed in is checked against the backend when the
password is checked; the additional check by email address in the accounts
table is dropped (`config/config.sample.php`, `lib/private/User/Session.php`).

For testing, the same tab has the field *Test Loginname* with the button
*Verify settings*: it tries to find a DN for the name entered with the current
login filter.

## Attribute mapping {#attributzuordnung}

*Advanced* area, sections *Directory Settings* and *Special Attributes*.

| Key | Label | Default | Effect |
| --- | --- | --- | --- |
| `ldap_display_name` | User Display Name Field | `displayName` | source of the display name |
| `ldap_user_display_name_2` | 2nd User Display Name Field | empty | appended in parentheses: `John Doe (john.doe@example.org)` |
| `ldap_group_display_name` | Group Display Name Field | `cn` | display name of the group |
| `ldap_email_attr` | Email Field | empty | if empty, `mail` is read |
| `ldap_quota_attr` | Quota Field | empty | attribute that holds the storage quota |
| `ldap_quota_def` | Quota Default | empty | applies if the attribute is missing or unusable |
| `home_folder_naming_rule` | User Home Folder Naming Rule | empty | attribute for the path of the home directory |
| `ldap_attributes_for_user_search` | User Search Attributes | empty | additional attributes the user search looks in |
| `ldap_attributes_for_group_search` | Group Search Attributes | empty | the same for groups |
| `ldap_exposed_attributes_for_user` | Exposed User Attributes | empty | attributes that other apps may query |

About the display name: if the attribute returns no value,
`UserEntry::getDisplayName()` falls back to `UserEntry::getUserId()`, that is,
to the value of `ldap_expert_username_attr`, or else to the UUID.

For the quota, `UserEntry::getQuota()` checks the value read. Valid values
are `none`, `default`, a number of bytes such as `1234`, and values with a unit
such as `1234 MB`. The order is:

1. value from `ldap_quota_attr`. If it is unusable, "Invalid quota …" is
   written to the log.
2. otherwise `ldap_quota_def`; if that is unusable too, another log entry.
3. otherwise the quota from owncloud.online itself.

About the home directory: the value of `home_folder_naming_rule` is stored
internally with the prefix `attr:`. An absolute path is used as is, a relative
one is placed below the data directory. If the attribute is missing from the
entry, the login aborts with an exception, unless this is turned off:

```bash
sudo -u www-data php8.4 occ config:app:set user_ldap enforce_home_folder_naming_rule --value=false
```

Below the field *User Search Attributes* is the note "Each attribute value is
truncated to 191 characters". It refers to the search terms that are written
from these attributes to the accounts table: `User::setSearchTerms()` cuts each
of them off after 191 characters.

### UUID {#uuid}

The UUID identifies an entry permanently, even if its DN changes. Without a
setting, the app tries `entryuuid`, `nsuniqueid`, `objectguid`, `guid`,
`ipauniqueid` in this order (`Connection::$uuidAttributes`) and remembers the
first attribute that returns a value. You can override this in the *Expert*
area, section *Override UUID detection*:

| Key | Label | Default |
| --- | --- | --- |
| `ldap_expert_uuid_user_attr` | UUID Attribute for Users: | empty |
| `ldap_expert_uuid_group_attr` | UUID Attribute for Groups: | empty |

An attribute you choose yourself must be retrievable and unique for users
**and** groups. If the app finds no UUID, it writes "Cannot determine UUID for
… Skipping." to the log and skips the entry. The user then does not exist for
owncloud.online.

## Internal username

*Expert* area, section *Internal Username*. This name is the ID under which an
account is kept internally.

Without a setting, it is built from the UUID (`UserEntry::getUserId()`,
`Access::dn2ocname()`). If `ldap_expert_username_attr` is set, it comes from
this attribute. In both cases, the value goes through
`Access::sanitizeUsername()`:

- transliteration to ASCII (`iconv` with `TRANSLIT`),
- spaces become `_`,
- everything outside `[a-zA-Z0-9+_.@-]` is dropped.

The mapping internal name ↔ UUID ↔ DN is stored in the tables
`oc_ldap_user_mapping` and `oc_ldap_group_mapping` (`Mapping\UserMapping`,
`Mapping\GroupMapping`). The DN is only cached; identification is by UUID. If
an entry moves within the directory tree, the app finds it again by its UUID
and writes the new DN to the mapping. The account stays the same.

**Why you should not change the internal username later:** the explanation in
the *Expert* area gives the reasons itself. The internal name is the default
name of the home directory, it is part of all remote URLs including the DAV
services, and all metadata is stored and assigned through it. So once the
mapping exists, it stays. Changes to `ldap_expert_username_attr` or to the
UUID attributes only affect **newly** mapped accounts; the app leaves existing
mappings alone.

For the same reason, the two buttons *Clear Username-LDAP User Mapping* and
*Clear Groupname-LDAP Group Mapping* in the *Expert* area are not maintenance
tools. They empty the mapping tables for **all** LDAP configurations at once
and leave remnants everywhere. They have no place on a production instance.

If the internal name calculated for a new entry is already used by an account
from another backend, `Access::shouldMapToUsername()` refuses the mapping, and
`Access::dn2ocname()` writes "Mapping collision for DN … Couldn't map to
identifer" to the log. If it is an existing LDAP account that is to be reused,
this can be allowed:

```bash
sudo -u www-data php8.4 occ config:app:set user_ldap reuse_accounts --value=yes
```

In addition, there is the system setting `ldapIgnoreNamingRules` in
`config/config.php`, which turns off the cleanup above completely. It is set to
`false` when the app is installed (`appinfo/install.php`). If you turn it on,
you allow any characters in internal names, with all the consequences for
paths and URLs.

## Sync with cron {#abgleich-per-cron}

The app brings **no** background job of its own; none is registered in
`appinfo/info.xml`. Without a sync, an account is only created at its first
login, and an account deleted in the directory remains in owncloud.online. The
sync is the core command `user:sync` (`core/Command/User/SyncBackend.php`):

```bash
# which backends are active?
sudo -u www-data php8.4 occ user:sync --list

# full sync
sudo -u www-data php8.4 occ user:sync ldap --missing-account-action=disable

# one account only
sudo -u www-data php8.4 occ user:sync ldap --uid=jdoe --missing-account-action=disable
```

`ldap` is the short form of `OCA\User_LDAP\User_Proxy`. More options:

| Option | Effect |
| --- | --- |
| `--list` / `-l` | lists the active backend classes |
| `--uid` / `-u` | syncs only the given account |
| `--seenOnly` / `-s` | only updates accounts that are already known instead of going through the whole directory |
| `--showCount` / `-c` | counts first so that the progress bar has a target |
| `--missing-account-action` / `-m` | `disable` or `remove`, see below |
| `--re-enable` / `-r` | enables disabled accounts again that reappear in the directory |

For use in cron, `--missing-account-action` is mandatory: without this option,
the command asks an interactive question and waits for input.

Entry in the crontab of the web server user, here hourly:

```bash
sudo crontab -u www-data -e
```

```
0  *  *  *  * /usr/bin/php8.4 /var/www/owncloud.online/occ user:sync ldap --missing-account-action=disable
```

The call deliberately has no `-f` here: with `-f`, the options of the command
would have to be separated from the options of PHP with `--`.

This is independent of the general `cron.php`, see
[Background jobs (cron)](background-jobs.en.md). With large directories, a
full sync takes a long time; then it makes sense to run hourly with
`--seenOnly` and once a day completely.

## When an account disappears from the directory {#konto-verschwindet}

The account does not disappear by itself. What actually happens:

1. **Right away:** the login fails. `User_LDAP::checkPassword()` looks up the
   entry with the login filter, gets no match, catches the
   `DoesNotExistOnLDAPException`, and returns `false`.
2. **Still there:** the account row, the mapping in `oc_ldap_user_mapping`, the
   home directory, files, and shares. For other users, the account looks
   unchanged, and its shares keep working.
3. **At the next `user:sync`:** `analyzeExistingUsers()` compares the accounts
   table with the backend and handles the missing account according to
   `--missing-account-action`.

| Value | Consequence |
| --- | --- |
| `disable` | The account is disabled. Login is impossible; data and shares are kept. If the entry reappears, `--re-enable` enables the account again. |
| `remove` | The account is deleted, **together with its data and files**. This cannot be undone. |

In regular operation, use `disable`. Only use `remove` once it has been
clarified who still needs the account's files; `occ files:transfer-ownership`
transfers them to another account beforehand.

The app's command clarifies a single case:

```bash
sudo -u www-data php8.4 occ ldap:check-user jdoe
```

It answers either "The user is still available on LDAP." or "The user does not
exist on LDAP anymore." and then suggests `occ user:delete`. Two limitations:
the name must be a mapped LDAP user, otherwise "The given user is not a
recognized LDAP user." appears; and as long as there are disabled LDAP
configurations, the command refuses to answer ("Cannot check user existence,
because disabled LDAP configurations are present."), because it cannot rule
out the entry reliably then. `--force` overrides this.

An entry that has moved is not an entry that has disappeared: if only the DN
changes, `User_LDAP::userExists()` finds it again by its UUID through
`resolveMissingDN()` and writes the new DN to the mapping.

## occ commands of the app {#occ-befehle}

All eight commands are listed in `appinfo/info.xml` under `<commands>`.

| Command | Arguments and options | Purpose |
| --- | --- | --- |
| `ldap:show-config` | `[configID]`, `--show-password`, `--output` | show the configuration; without an ID, all |
| `ldap:set-config` | `configID configKey configValue` | set a configuration value |
| `ldap:test-config` | `configID` | check the configuration and try a bind |
| `ldap:create-empty-config` | `[configID]` | create an empty configuration |
| `ldap:delete-config` | `configID` | delete a configuration |
| `ldap:search` | `search`, `--group`, `--limit`, `--offset` | user or group search across the active configurations |
| `ldap:check-user` | `ocName`, `--force` | check whether an account still exists in the directory |
| `ldap:invalidate-cache` | – | empty the LDAP cache of all backends |

`ldap:test-config` has four answers:

| Output | Meaning |
| --- | --- |
| "The configuration is valid and the connection could be established!" | everything is fine |
| "The configuration is invalid. …" | required values are missing, or the login filter contains no `%uid` |
| "The configuration is valid, but the Bind failed. …" | server reachable, but user DN or password wrong |
| "Your LDAP server was kidnapped by aliens." | unexpected return value |

The required values that `doCriticalValidation()` enforces are `ldap_host`,
`ldap_port`, `ldap_display_name`, `ldap_group_display_name`,
`ldap_login_filter`, and at least one base DN.

## More keys {#weitere-schluessel}

| Key | Where | Default | Effect |
| --- | --- | --- | --- |
| `user_ldap.enable_medial_search` | `config/config.php` | `false` | also matches in the middle of a name (`*input*` instead of `input*`). Applies to all connections and can slow down large directories considerably without a suitable index. |
| `ldapIgnoreNamingRules` | `config/config.php` | `false` | turns off the cleanup of internal usernames |
| `reuse_accounts` | app setting `user_ldap` | `no` | allows reusing an existing LDAP account with the same name |
| `resolve_uid_by_legacy_dn` | app setting `user_ldap` | `true` | recognizes accounts whose DN was stored in an old notation |
| `enforce_home_folder_naming_rule` | app setting `user_ldap` | `true` | aborts if the home directory attribute is missing from the entry |

App settings are read and set with the core commands:

```bash
sudo -u www-data php8.4 occ config:app:get user_ldap reuse_accounts
sudo -u www-data php8.4 occ config:app:set user_ldap reuse_accounts --value=yes
```

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| The `ldap:` commands are missing from `occ` | the app is not enabled | `occ app:enable user_ldap` |
| Warning that the PHP LDAP module is missing | the PHP extension `ldap` is not loaded | install the module, reload PHP-FPM, check with `php8.4 -m` |
| `ldap:test-config` reports "The configuration is invalid." | a required value is missing, or the login filter contains no `%uid` | check the required values with `ldap:show-config`; the log has the line "Configuration Error (prefix …)" with the missing field |
| `ldap:test-config` reports "the Bind failed" | user DN or password wrong, or only one of the two is set | fill in both fields or leave both empty (anonymous access) |
| Nobody can log in, `ldap:test-config` is green | `ldap_configuration_active` is `0`, so the connection is skipped | `occ ldap:set-config s01 ldap_configuration_active 1` |
| Login with the user name works, with the email address it does not | `ldap_loginfilter_email` is `0` (default) | check *LDAP / AD Email Address* and let the wizard rebuild the login filter |
| A changed quota or email address does not come through | the values are cached, `ldap_cache_ttl` (default 600 s) | `occ ldap:invalidate-cache`, or change `ldap_cache_ttl`; a change also empties the cache |
| The quota is ignored | the value in the attribute is unusable | the log has "Invalid quota <…>"; valid values are `none`, `default`, `1234`, `1234 MB` |
| A user is missing from the list, without an error message | the log has "Cannot determine UUID for … Skipping." | set the UUID attribute explicitly (`ldap_expert_uuid_user_attr`) |
| A new user is not created | the log has "Mapping collision for DN … Couldn't map to identifer"; the internal name is already taken | rename the account from the other backend; for an LDAP account, `occ config:app:set user_ldap reuse_accounts --value=yes` |
| The search only finds users when typing the first characters | search terms only get a trailing `*` | `'user_ldap.enable_medial_search' => true` in `config/config.php`; mind the performance cost |
| `ldap:check-user` aborts with "Cannot check user existence" | there are disabled LDAP configurations | activate or delete the configuration; otherwise use `--force` |
| `user:sync` hangs in cron | without `--missing-account-action`, the command asks a question | always pass the option; use `disable` in regular operation |
| Login aborts with "Home dir attribute can't be read from LDAP" | `home_folder_naming_rule` points to an attribute that the entry does not have | fill in the attribute, or `occ config:app:set user_ldap enforce_home_folder_naming_rule --value=false` |
| StartTLS turns itself off | `ldap_host` starts with `ldaps://`; the two do not work together | leave it as it is; the connection is already encrypted |
| The wizard tabs take very long | the wizard queries object classes and groups from the server | check *Manually enter LDAP filters* and write the filters yourself |

The app's messages are in the server log under the app ID `user_ldap`, see
[Server log and error messages](logging.en.md).
