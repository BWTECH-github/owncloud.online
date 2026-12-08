# PHP 8.4 compatibility

owncloud.online runs on PHP 8.4. The core and the plugins have to be tested
against it.

## Rules

- No dynamic properties without explicit handling.
- Do not introduce new calls to deprecated PHP functions.
- Match method signatures with parent classes and interfaces.
- Set nullable and return types deliberately.
- Test Composer dependencies against PHP 8.4.
- Do not ignore warnings and deprecation notices.

## Checks

```bash
composer install
make
php8.4 occ app:check-code <app_id>
php8.4 occ maintenance:repair
```

If a plugin has its own tests:

```bash
composer test
vendor/bin/phpunit
vendor/bin/phpstan analyse
```

## Plugin metadata

`appinfo/info.xml` has to be correct:

- Name: the visible app name, without extra text in the heading.
- Author: the original authors plus `modified by BW-Tech GmbH` if the plugin is
  based on third-party code.
- Description: mentions that BW-Tech GmbH adapted the plugin.
- PHP compatibility: do not set an old maximum PHP version if PHP 8.4 is
  supported.

Example:

```xml
<name>PDF Viewer</name>
<author>Original authors, modified by BW-Tech GmbH</author>
```
