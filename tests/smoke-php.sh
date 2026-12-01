#!/bin/sh
# Chạy trong container PHP để kiểm tra binary độc lập trên Linux.
set -eu
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
printf '%s\n' '{"secrets":["DB_PASSWORD","JWT_PRIVATE_KEY"]}' > envseal.json
php -r '
$key = openssl_pkey_new(["private_key_type" => OPENSSL_KEYTYPE_EC, "curve_name" => "prime256v1"]);
if (!openssl_pkey_export($key, $pem)) exit(1);
file_put_contents(".env", "DB_PASSWORD=\"smoke # pass\"\nJWT_PRIVATE_KEY=\"".$pem."\"\n");
'
unica-envseal encrypt
unica-envseal check
if grep -q 'BEGIN PRIVATE KEY\|smoke # pass' .env; then exit 1; fi
unica-envseal run -- php -r '
$key = openssl_pkey_get_private(getenv("JWT_PRIVATE_KEY"));
if ($key === false || getenv("DB_PASSWORD") !== "smoke # pass") exit(1);
if (!openssl_sign("envseal", $signature, $key, OPENSSL_ALGO_SHA256)) exit(1);
if (openssl_verify("envseal", $signature, openssl_pkey_get_details($key)["key"], OPENSSL_ALGO_SHA256) !== 1) exit(1);
echo "PHP ký và xác minh thành công.\n";
'
