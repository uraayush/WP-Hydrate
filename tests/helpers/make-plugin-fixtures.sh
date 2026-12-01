#!/usr/bin/env bash
# Builds mock wordpress.org plugin zips for tests/plugins.test.ts.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf fixtures/_plugin_src fixtures/contact-form-7.zip fixtures/no-header.zip fixtures/evil-plugin.zip

mkdir -p fixtures/_plugin_src/contact-form-7
printf '<?php\n/* Plugin Name: Contact Form 7 */\n' > fixtures/_plugin_src/contact-form-7/contact-form-7.php
printf 'readme\n' > fixtures/_plugin_src/contact-form-7/readme.txt
(cd fixtures/_plugin_src && zip -qr ../contact-form-7.zip contact-form-7)
rm -rf fixtures/_plugin_src

mkdir -p fixtures/_plugin_src/no-header
printf '<?php // not a plugin header\n' > fixtures/_plugin_src/no-header/no-header.php
(cd fixtures/_plugin_src && zip -qr ../no-header.zip no-header)
rm -rf fixtures/_plugin_src

mkdir -p fixtures/_plugin_src/evil-plugin
printf '<?php\n/* Plugin Name: Evil */\n' > fixtures/_plugin_src/evil-plugin/evil-plugin.php
ln -s /etc/passwd fixtures/_plugin_src/evil-plugin/passwd-link
(cd fixtures/_plugin_src && zip -qry ../evil-plugin.zip evil-plugin)
rm -rf fixtures/_plugin_src

echo "built plugin fixtures"
