#!/usr/bin/env bash
# Builds tests/fixtures/core.zip mimicking a wordpress.org release zip:
# everything under a top-level "wordpress/" directory, including a wp-content/
# entry that must be IGNORED by the installer.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf fixtures/_core_src fixtures/core.zip
mkdir -p fixtures/_core_src/wordpress/wp-admin \
         fixtures/_core_src/wordpress/wp-includes \
         fixtures/_core_src/wordpress/wp-content/plugins/hello
echo '<?php $wp_version = "6.8.3";' > fixtures/_core_src/wordpress/wp-includes/version.php
echo '<?php /* install */'          > fixtures/_core_src/wordpress/wp-admin/install.php
echo '<?php /* settings */'         > fixtures/_core_src/wordpress/wp-settings.php
echo '<?php /* login */'            > fixtures/_core_src/wordpress/wp-login.php
echo 'ok'                          > fixtures/_core_src/wordpress/license.txt
echo '<?php /* must be ignored */'  > fixtures/_core_src/wordpress/wp-content/plugins/hello/hello.php
(cd fixtures/_core_src && zip -qr ../core.zip wordpress)
rm -rf fixtures/_core_src
echo "built fixtures/core.zip"

# Builds tests/fixtures/symlink-core.zip: a zip containing a SYMLINK entry under
# wordpress/wp-includes/ (target outside the staging tree) — must be rejected by the
# installer's symlink-entry rail during validation.
rm -rf fixtures/_core_src fixtures/symlink-core.zip
mkdir -p fixtures/_core_src/wordpress/wp-includes
echo '<?php $wp_version = "6.8.3";' > fixtures/_core_src/wordpress/wp-includes/version.php
# Include a valid core root file so validation reaches the onEntry symlink rail
# (otherwise the test would fail earlier on the missing wp-settings.php check).
echo '<?php /* settings */'          > fixtures/_core_src/wordpress/wp-settings.php
ln -s /etc/passwd fixtures/_core_src/wordpress/wp-includes/shell.php
(cd fixtures/_core_src && zip -ry ../symlink-core.zip wordpress)
rm -rf fixtures/_core_src
echo "built fixtures/symlink-core.zip"
