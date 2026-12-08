# Two-factor authentication

owncloud.online checks the second factor in the core, but does not provide it
itself: the factor comes from an app that registers itself in its `info.xml`
under `<two-factor-providers>`. For time-based one-time passwords (TOTP), that
is the app `twofactor_totp`. Without such an app enabled, the login does not
ask for a second factor, not even when enforcement is turned on.

## Providing the provider app {#provider-app}

The app is not part of the core release; it is installed from the Market like
other apps (see [Apps and Marketplace](apps-market.en.md)) and then enabled:

```bash
sudo -u www-data php8.4 occ app:enable twofactor_totp
```

The QR codes are rendered with imagick, and the app requires the extension in
its `info.xml` (`<lib>imagick</lib>`). Without `php8.4-imagick`, the secret
cannot be shown as a QR code, neither in the account settings nor on the login
page.

To see which apps are enabled:

```bash
sudo -u www-data php8.4 occ app:list
```

## Setting up the second factor in an account {#einrichten}

Go to **Settings → Personal → Security**, section **TOTP Second-factor Auth**:

1. Check **Activate TOTP**. The server then creates a new secret and shows it
   together with a QR code.
2. Scan the QR code with the authenticator app. If you cannot scan, enter the
   value shown after *This is your new TOTP secret:* by hand.
3. Enter the six-digit code shown in the **Authentication code** field and
   click **Verify**. The answer is *Verified* or *Not verified*.

Step 3 is the one that matters: only a **verified** secret counts. If the box
is checked but no code is ever verified, the login stays unchanged; the next
time the page is opened, the box is empty again, because its state depends on
the verified secret. If the box is unchecked again, the server deletes the
secret; activating it again creates a new one and requires a new scan.

About timing: the code changes every 30 seconds, and the check accepts three
time steps in both directions, that is, about one and a half minutes of
difference between the server clock and the device clock. A code that has
already been accepted is not accepted a second time; the last verified code is
stored for this purpose.

## Enforcing the second factor {#erzwingen}

Enforcement is under **Settings → Admin → Security**, section **Two-factor
Authentication**. It has two controls:

- the checkbox **Enforce two-factor authentication to all the users**
- the field **Exclude the following groups from enforcing two-factor
  authentication**

Both controls write to the app configuration:

| Key | App | Meaning |
| --- | --- | --- |
| `enforce_2fa` | `core` | `yes` turns enforcement on; any other value leaves it off |
| `enforce_2fa_excluded_groups` | `core` | JSON list of the excluded groups, default `[]` |

The same setting on the command line:

```bash
sudo -u www-data php8.4 occ config:app:set core enforce_2fa --value yes
sudo -u www-data php8.4 occ config:app:set core enforce_2fa_excluded_groups --value '["IT","Board"]'
sudo -u www-data php8.4 occ config:app:get core enforce_2fa
sudo -u www-data php8.4 occ config:app:get core enforce_2fa_excluded_groups
```

To turn it off, use `--value no` or delete the key:

```bash
sudo -u www-data php8.4 occ config:app:delete core enforce_2fa
```

### What enforcement per group actually does {#je-gruppe}

The model only knows exceptions, not an allowlist: enforcement applies to
everyone, and the groups entered are exempt from it. If it is to apply to a
single group only, all other groups have to be on the exception list, and
accounts that are in no group cannot be exempted this way, because the check
only compares group memberships. Members of excluded groups can still set up
the factor voluntarily; the user interface points this out as well.

### Behavior with an enforced factor {#verhalten}

- Accounts without a factor set up are not locked out: on the factor page, the
  app creates a secret and shows the QR code, so the setup takes place right
  at login. The code entered also counts as the verification of the new
  secret.
- Enforcement overrides the per-account disabling (see below).
- Without an enabled provider app, enforcement has no effect, because there is
  no factor that could be requested.

The flow after a correct password: the page **Two-step verification** appears
with the list of available factors; with exactly one factor, it goes straight
to entering the code. Until the code is correct, the middleware does not let
you reach any other page; only **Cancel login** leads out.

## App passwords and client sync {#app-passwoerter}

If a second factor applies to an account, the server rejects every client
login that sends the account password. Requests with an app password (device
token) keep working unchanged.

| Access path | Behavior with an active second factor |
| --- | --- |
| Login in the browser | unchanged; the factor is requested |
| Client with the account password (WebDAV, OCS) | rejected; the log shows `Login failed: '<account>' (Remote IP: '<ip>')` |
| Client with an app password | keeps working |
| Token issuance through `index.php/token/generate` | rejected with HTTP 401 |
| Browser session already logged in | is not asked for the factor afterwards; the request happens at login |

Existing app passwords remain valid. Turning on the second factor does not
revoke any tokens. That is convenient for running clients, but it is also the
weak point of the measure: a leaked app password still bypasses the second
factor. If you introduce the factor to rule out compromised credentials, go
through the tokens and revoke them.

Tokens are managed and created under **Settings → Personal → Security**,
section **App passwords / tokens**: enter a name, click **Create new app
passcode**, and *Username* and *Password / Token* are then shown once. On the
same page, the *Sessions* section lists the web, desktop, and mobile clients
that are currently logged in.

Independently of the second factor, login with the account password can be
blocked for all clients, in `config/config.php`:

```php
'token_auth_enforced' => true,
```

The browser login is not affected by this.

## When an account has lost its second factor {#faktor-verloren}

The second factor cannot be recovered, only reset. Afterwards, the account
sets up a new device.

In the admin interface, use **Settings → Admin → User Authentication**,
section **TOTP Admin Reset**: find the account with *Search users*, select it
in the list, and click *Reset selected*. *Reset all TOTP setups* resets every
setup on the instance.

The same on the command line:

```bash
sudo -u www-data php8.4 occ twofactor_totp:delete-secret alice
sudo -u www-data php8.4 occ twofactor_totp:delete-secret alice bob
sudo -u www-data php8.4 occ twofactor_totp:delete-secret --all
```

Without an account and without `--all`, the command aborts with a note. The
output names the number of deleted secrets per account.

What happens afterwards depends on enforcement: if it applies to the account,
the account sets itself up again on the factor page at the next login. If it
does not, the second factor is simply off for this account until it turns it
on again in the account settings.

Two more ways that keep the secret:

```bash
# turn off the factor for an account without deleting the secret
sudo -u www-data php8.4 occ user:setting alice core two_factor_auth_disabled --value 1

# undo the disabling
sudo -u www-data php8.4 occ user:setting alice core two_factor_auth_disabled --delete

# mark the secret as "not verified"; the factor is then off unless enforcement applies
sudo -u www-data php8.4 occ twofactor_totp:set-secret-verification-status false --uid alice
```

Both ways only work as long as enforcement does not apply to this account;
enforcement is checked first. With an enforced factor, a secret marked as "not
verified" merely leads back to the factor page, where the same secret appears
again as a QR code. The provisioning API also allows disabling through
`two_factor_auth_disabled`, with a PUT to `ocs/v1.php/cloud/users/<uid>` and the
key `two_factor_auth_enabled` (value `true` or `false`); the same field appears
read-only in the account data.

Cleaning up secrets of accounts that have already been deleted:

```bash
sudo -u www-data php8.4 occ twofactor_totp:delete-redundant-secret
```

> **Caution:** if the app `twofactor_totp` is disabled, it deletes the secrets
> of **all** accounts through a hook. Disabling it "just briefly for testing"
> therefore costs the setup of the entire instance. Deleting an account also
> removes its secret.

## Interaction with login throttling {#anmeldebremse}

The throttling against password guessing counts failed **password** checks per
combination of IP address and login name. The first attempts are free; after
that, a waiting time grows, which the login form shows as the remaining time.
For correct counting behind a reverse proxy, `trusted_proxies` must be set
correctly, see [Security and setup warnings](security-hardening.en.md).

For the second factor, the order is decisive:

1. Wrong password: the attempt is counted, and the factor page is never
   reached.
2. Correct password: the counter for this pair of IP and login name is
   cleared, and the factor page follows.
3. Wrong code on the factor page: the attempt is **not** counted. The core
   only writes a warning to the log:
   `Two factor verify failed: '<account>' (Remote IP: '<ip>')`.

The throttling therefore protects the password, not the second factor. After
any number of wrong codes, there is neither a waiting time nor a lock; against
guessing the code, there are only its six digits, the narrow time window, and
the block against reusing a code. If you consider that too little, monitor the
log line mentioned, see [Server log and error messages](logging.en.md).

If the app `brute_force_protection` is enabled, it provides the policy for the
login and for share passwords. The built-in throttling steps back on exactly
these two paths, so that two mechanisms do not count side by side and state
two different waiting times. It remains responsible for all other actions.

## Troubleshooting {#fehlersuche}

| Symptom | Cause | Fix |
| --- | --- | --- |
| Enforcement is on, but no code is requested | no app with `<two-factor-providers>` is enabled; without a factor, enforcement has nothing to enforce | `occ app:enable twofactor_totp`, then check `occ app:list` |
| Box checked in the account, but nothing changes at login | the secret was never verified with a code; only verified secrets count | enter a code and click **Verify** until *Verified* appears |
| Codes are rejected although the app shows them | the clock of the server or the device differs by more than about one and a half minutes | check time synchronization on the server and the device |
| The same code is not accepted a second time | the last verified code is stored and blocked from reuse | wait for the next code |
| No QR code, the setup fails | `php8.4-imagick` is missing; the app requires the extension | install the extension, reload PHP-FPM |
| A desktop or mobile client reports login errors, the browser works | the client sends the account password, which is blocked with an active second factor (log: `Login failed: …`) | create an app password and enter it in the client instead of the account password |
| An old client still reaches the data although the factor is active | an app password created before the change is still valid | revoke the token under **Personal → Security → App passwords / tokens** |
| An excluded group is still forced to use the factor | `enforce_2fa_excluded_groups` does not contain a valid JSON list, or a group name is misspelled | check `occ config:app:get core enforce_2fa_excluded_groups` and set it again |
| `two_factor_auth_disabled` has no effect for an account | enforcement applies to this account and is checked first | exempt the account's group or turn enforcement off |
| After disabling `twofactor_totp`, all setups are gone | disabling deletes all secrets through a hook | have the accounts set up again; do not disable the app for testing |
| Several wrong codes have no consequences | the login throttling only counts password attempts, not factor attempts | monitor the log for `Two factor verify failed` |
