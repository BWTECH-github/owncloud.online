# Login with OAuth2 and OpenID Connect

owncloud.online ships two separate apps for passwordless login, which have
different tasks: `oauth2` makes the instance itself an authorization server so
that the desktop, Android, and iOS clients as well as third-party applications
can be connected without the user's password. `openidconnect` reverses the
direction and logs users in against an external provider. Both apps can be
enabled at the same time.

## What each app does {#was-welche-app-macht}

| | OAuth2 (`oauth2`) | OpenID Connect (`openidconnect`) |
| --- | --- | --- |
| Role | owncloud.online issues tokens | owncloud.online checks tokens of an external provider |
| Accounts are | local in owncloud.online | at the identity provider |
| Configuration | clients in the database, with `occ` or in the admin settings | `config.php` or app configuration |
| Settings page | Settings → Admin → *User Authentication* | Settings → Admin → *OpenID Connect* |

Both apps register an authentication module for `Bearer` tokens. If `oauth2`
does not know a token presented to it and `openidconnect` is enabled, `oauth2`
passes the token on instead of rejecting the request (`lib/AuthModule.php`).
Mixed operation with local OAuth2 clients and login through the provider is
therefore possible.

Neither module knows the user's password. Encryption with per-user keys
therefore does not work with such sessions, only the master key, see
[Encryption](encryption.en.md).

## Setting up OAuth2 {#oauth2}

### Enable the app {#oauth2-aktivieren}

```bash
sudo -u www-data php8.4 occ app:enable oauth2
```

The app creates its database tables through its migrations. The same
migrations also add three clients with built-in IDs: *Desktop Client*,
*Android*, and *iOS*. They exist right after you enable the app and do not have
to be created by hand; `occ oauth2:list-clients` shows them.

### Create a client {#client-anlegen}

```bash
sudo -u www-data php8.4 occ oauth2:add-client \
  "Third-party application" \
  "<client-id>" \
  "<client-secret>" \
  "https://app.example.com/oauth/callback"
```

The name must be new; the three bundled names are already taken.

| Argument | Required | Meaning |
| --- | --- | --- |
| `name` | yes | display name on the consent page, must be unique |
| `client-id` | yes | ID of the client, at least 32 characters |
| `client-secret` | yes | secret of the client, at least 32 characters |
| `redirect-url` | yes | redirect URL, must be a valid URL |
| `allow-sub-domains` | no | `true` or `false`, default `false` |
| `trusted` | no | `true` skips the consent page, default `false` |
| `force-trust` | no | `true` allows `trusted` for `localhost` as well |

More commands:

```bash
# show all clients including their secrets
sudo -u www-data php8.4 occ oauth2:list-clients

# change a single value
sudo -u www-data php8.4 occ oauth2:modify-client "Desktop Client" redirect-url "http://localhost:*"

# remove a client
sudo -u www-data php8.4 occ oauth2:remove-client "<client-id>"
```

`oauth2:modify-client` accepts the keys `name`, `client-id`, `client-secret`,
`redirect-url`, `allow-sub-domains`, and `trusted`.

In the admin settings under *User Authentication*, the same clients are listed
under *OAuth 2.0* → *Registered clients*. The *Add client* form only has
*Name*, *Redirection URI*, *Allow subdomains*, and *Trusted client*; the ID and
secret are generated randomly. A client with a predefined ID can therefore
only be created with `occ oauth2:add-client`, or set to the desired values
afterwards with `occ oauth2:modify-client`.

### Redirect URLs of the clients {#rueckleit-urls}

The values are built into each client. The migration already registers them on
the server; the table is for comparison.

| Client | Registered redirect URL | Client ID |
| --- | --- | --- |
| Desktop Client | `http://localhost:*`; the client chooses the port freely | `xdXOt13JKxym1B1QcEncf2XDkLAexMBFwiT9j6EfhhHFJhs2KM9jbjTmf8JBXE69` |
| Android | `oc://android.owncloud.com` | `e4rAsNUSIUs0lF4nbv9FmCeUkTlV9GdgTLDH1b5uie7syb90SzEVrbN7HIpmWJeD` |
| iOS | `oc://ios.owncloud.com` | `mxd5OQDk6es5LzOzRvidJNfXLUZS2oN3oUFeXPP8LpPrhx3UroJFduGEYIBOxkY1` |

For iOS, server and client differ: on the server, `oc://ios.owncloud.com` is
registered, while the branding of the iOS client
(`ownCloud/Resources/Theming/Branding.plist`) contains
`oc://ios.owncloud.online` and still has the placeholder
`TODO_REGISTER_ON_OWNCLOUD_ONLINE` for the ID and secret. Before rolling out an
iOS client of your own, both sides have to be aligned.

The matching secrets are in the source code of the clients
(`src/libsync/theme.cpp` for the desktop client,
`owncloudApp/src/main/res/values/setup.xml` for Android). They are not a
protection mechanism, only the second part of the agreed identifier; the
actual protection lies in the redirect URL and in PKCE.

When the code is redeemed, the app checks the protocol, host, path, and query
of the redirect URL for exact equality. The port is only not checked if the
registered URL starts with `http://localhost:*`. Other hosts below the
registered domain are only allowed if `allow-sub-domains` is set
(`lib/Utilities.php`).

### Consent page {#zustimmungsseite}

Without `trusted`, the user sees a page in the browser with the client name
and the button *Authorize*; below it, *Switch users to continue* leads to a new
login. With `trusted`, this page is skipped and the client gets the
authorization code directly. `localhost` and `127.0.0.1` can only be entered as
trusted with `force-trust`. That is meant for test setups, not for production
instances.

### Endpoints and lifetimes {#endpunkte}

| Purpose | Address |
| --- | --- |
| Authorization | `/index.php/apps/oauth2/authorize` |
| Token | `/index.php/apps/oauth2/api/v1/token` |
| UserInfo | `/index.php/apps/oauth2/api/v1/userinfo` |

An authorization code is valid for 600 seconds, an access token for 3600
seconds; after that, the client gets a new one with the refresh token. A daily
background job removes expired codes and tokens, but only one week after they
expire. If cron does not run, the rows remain in the database; they are
rejected anyway. See [Background jobs (cron)](background-jobs.en.md).

## Setting up OpenID Connect {#openid-connect}

### Requirements {#oidc-voraussetzungen}

```bash
sudo -u www-data php8.4 occ app:enable openidconnect
```

As soon as a configuration is stored, the app requires a distributed cache on
every web request and otherwise aborts with
`A real distributed mem cache setup is required`. `memcache.distributed` falls
back to `memcache.local`; if neither is set, the instance can no longer be used
once it has been configured. So set up Redis or APCu **beforehand**, see
[Security and setup warnings](security-hardening.en.md).

### Configuration in config.php {#oidc-config-php}

```php
'openid-connect' => [
    'provider-url'     => 'https://idp.example.com',
    'client-id'        => 'owncloud-online',
    'client-secret'    => '…',
    'scopes'           => ['openid', 'profile', 'email'],
    'mode'             => 'userid',
    'search-attribute' => 'preferred_username',
    'loginButtonName'  => 'Log in with your company account',
    'autoRedirectOnLoginPage' => false,
],
```

`mode` decides how the user is looked up: `userid` compares the claim named in
`search-attribute` with the user ID, `email` searches by email address.
`allowed-user-backends` restricts the login to certain user backends. Without
it, all are allowed.

The app can create new accounts itself:

```php
'auto-provision' => [
    'enabled'            => true,
    'groups'             => ['oidc-users'],
    'email-claim'        => 'email',
    'display-name-claim' => 'name',
    'picture-claim'      => 'picture',
    'update'             => ['enabled' => true],
],
```

In the same `auto-provision` block, `provisioning-claim` and
`provisioning-attribute` work together as a filter: the account is only created
if the named claim is a list and contains the required attribute. With
`mode => 'email'`, newly created accounts get a generated ID of the form
`oidc-user-<random>`, because the email address is then the lookup key, not
the ID.

### Configuration in the admin settings {#oidc-verwaltungsbereich}

Settings → Admin → *OpenID Connect* maintains the same values through a form.
Its fields are labeled *Provider URL*, *Client ID*, *Client secret*, *Lookup
mode*, *Search claim*, and so on; these labels are not translated and appear in
English in every language.

The order of precedence matters: saved form values are stored as app
configuration of the app `openidconnect` under the key `openid-connect` and
take **precedence** over `config.php`. As long as they exist, every change to
`config.php` has no effect. At the top, under *Configuration source*, the page
shows which source is currently in use. The button *Use system config* deletes
the app configuration again; on the command line:

```bash
# view the saved app configuration
sudo -u www-data php8.4 occ config:app:get openidconnect openid-connect

# discard the app configuration; config.php applies again afterwards
sudo -u www-data php8.4 occ config:app:delete openidconnect openid-connect

# check the block from config.php
sudo -u www-data php8.4 occ config:list system
```

### What to register at the provider {#beim-anbieter}

| Purpose | Address |
| --- | --- |
| Redirect URI | `https://cloud.example.com/index.php/apps/openidconnect/redirect` |
| Logout by the provider | `https://cloud.example.com/index.php/apps/openidconnect/logout` |
| Discovery pass-through | `https://cloud.example.com/index.php/apps/openidconnect/config` |

The redirect URL can be overridden with `redirect-url`, for example if a proxy
in front of the instance serves a different address. The logout address
expects the parameters `iss` and `sid`. `iss` must have the same domain as the
configured `provider-url`: protocol, host, and port are compared, the path is
not. If it does not match or one of the two parameters is missing, the session
ID is not removed from the cache; a browser session that is still active in
the same call is logged out independently of this.

On the login page, a button with the text from `loginButtonName` appears under
*Alternative Logins*. With `autoRedirectOnLoginPage => true`, every call of the
login page is instead redirected to the provider immediately, and the local
login form can no longer be reached.

## Rewriting .well-known addresses {#well-known}

When setting up an account, the desktop client first queries
`/.well-known/openid-configuration` and takes the authorization and token
endpoints from the answer. A standard installation, however, does not serve
exactly this address: the bundled `.htaccess` only maps `host-meta` (also
`host-meta.json`), `carddav`, and `caldav`, and answers everything else that
starts with a dot with 404, except for `acme-challenge` and `pki-validation`.

The result is not a visible error, but a silent fallback: if the query fails,
the owncloud.online desktop client switches to the old OAuth2 routes
`/index.php/apps/oauth2/authorize` and `/index.php/apps/oauth2/api/v1/token`.
The client then keeps logging in locally, although OpenID Connect is set up.

For the query to work, the web server has to rewrite:

| Requested address | Target |
| --- | --- |
| `/.well-known/openid-configuration` | `/index.php/apps/openidconnect/config` |

Apache, in the virtual host configuration:

```apache
RewriteEngine on
RewriteRule ^/\.well-known/openid-configuration$ /index.php/apps/openidconnect/config [PT,L]
```

nginx:

```nginx
location = /.well-known/openid-configuration {
    return 301 /index.php/apps/openidconnect/config;
}
```

Two points about this:

- The rule belongs in the virtual host configuration, not in the `.htaccess`.
  The `.htaccess` is part of the release package and is replaced by the
  package version during an update. Behind nginx, it is not read anyway.
- It must come before the rule that rejects paths with a leading dot.

The target route passes the provider's discovery document through. It answers
with an empty JSON list (`[]`) as long as no OpenID Connect configuration is
stored; then the fallback to the OAuth2 routes applies again.

## Revoking sessions {#sitzungen-zurueckziehen}

**Users:** Settings → Personal → *Security* → *OAuth 2.0* → *Authorized
Applications*. The delete icon in the row (*Revoke authorization*) removes the
authorization codes, access tokens, and refresh tokens of this client for this
account. Other users of the same client are not affected.

**Administrators:** if a client is deleted under *User Authentication*, all
codes and tokens of this client are removed for all users as well.

`occ oauth2:remove-client` behaves differently: the command only deletes the
client entry. Access tokens already issued therefore remain valid until they
expire (at most one hour), while a refresh after that fails with
`invalid_client`. If you want to close access immediately, delete the client in
the admin settings.

When a user is deleted, their codes and tokens are removed automatically.

**OpenID Connect:** logging out of the web interface calls `revokeToken` and
`signOut` at the provider; `post_logout_redirect_uri` determines where the
browser goes afterwards. Conversely, the provider can end a session through
the logout address with `iss` and `sid`: the session ID is then removed from
the distributed cache, and the user is logged out on the next request. If the
instance runs on several nodes, all nodes must share this cache; otherwise, the
logout only takes effect on one of them.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| `invalid_client` at the token endpoint | client ID or secret does not match, or the reverse proxy does not pass the `Authorization` header through | compare the values with `occ oauth2:list-clients`; pass the header through in the proxy |
| `invalid_grant`, `auth grant redirect uri invalid` | the redirect URL sent by the client differs; protocol, host, path, and query must match exactly | correct the registered URL with `occ oauth2:modify-client <name> redirect-url <url>` |
| "Request not valid" page instead of the consent page | unknown `client_id` or a redirect URL that does not match | create the client or align the redirect URL |
| The desktop client logs in locally although OpenID Connect is set up | `/.well-known/openid-configuration` returns 404, and the client falls back to the OAuth2 routes | set up the rewrite in the web server |
| Every page aborts with "A real distributed mem cache setup is required" | OpenID Connect is configured, but there is no distributed cache | set `memcache.local` or `memcache.distributed` |
| "Configuration issue in openidconnect app" at login | the configuration is missing or is not valid JSON | check `occ config:app:get openidconnect openid-connect` and `occ config:list system` |
| Changes to `config.php` have no effect | an app configuration overrides them | `occ config:app:delete openidconnect openid-connect`, or *Use system config* in the form |
| "… is not unique." at login | `mode` is `email`, and several accounts share the address | switch `mode` to `userid`, or clean up the accounts |
| "User … is not known." | the account does not exist locally, and automatic provisioning is off | check `search-attribute`, or turn on `auto-provision` |
| "User is from wrong user backend" | `allowed-user-backends` excludes the account's backend | add the backend or remove the restriction |
| Encryption fails after a token login | the authentication modules do not know a password | use the master key only, see [Encryption](encryption.en.md) |
| Expired tokens stay in the database | the daily cleanup job does not run | check cron, see [Background jobs (cron)](background-jobs.en.md) |

Detailed messages of both apps are in the log, see
[Server log and error messages](logging.en.md).
