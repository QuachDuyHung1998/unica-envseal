# Unica EnvSeal cho Laravel

Package Composer `hungqd/envseal-laravel` cung cấp CLI mã hóa, giải mã và adapter cho config cache của Laravel 13 (PHP 8.3 trở lên). Mỗi ứng dụng giữ file env và khóa riêng trên server của mình.

1. Trong thư mục dự án, chạy:

    ```sh
    composer require hungqd/envseal-laravel
    vendor/bin/unica-envseal --version
    ```

    Commit `composer.json` và `composer.lock` của ứng dụng. Các server lấy đúng phiên bản bằng `composer install`. CLI đi kèm binary cho Linux glibc x64/arm64 và macOS Apple Silicon. Lần đầu chạy, CLI kiểm tra SHA-256 và giải nén binary vào `$XDG_CACHE_HOME/unica-envseal` hoặc `$HOME/.cache/unica-envseal`. Tài khoản chạy CLI cần thư mục cache riêng, ghi được và cho phép thực thi. Cài đặt và các lần chạy sau đó dùng binary đi kèm, không cần cài Node.js.

2. Tạo `envseal.json` ở thư mục gốc. Với dự án dùng chung `DB_PASSWORD` cho bốn connection mặc định:

    ```json
    {
      "secrets": ["DB_PASSWORD"],
      "laravel": {
        "DB_PASSWORD": [
          "database.connections.mariadb.password",
          "database.connections.mysql.password",
          "database.connections.pgsql.password",
          "database.connections.sqlsrv.password"
        ]
      }
    }
    ```

    Điều chỉnh danh sách theo các đường dẫn có thật trong `config/`. Khai báo tất cả vị trí dùng chung secret. Dùng danh sách rỗng nếu ứng dụng chỉ đọc secret ngoài config. [Ví dụ có thêm khóa JWT](https://github.com/QuachDuyHung1998/envseal-laravel/blob/main/examples/envseal.laravel.json).

    Thử trên bản staging. Lệnh đầu ghi đè các giá trị được chọn trong `.env.staging` bằng bản mã và tạo `.env.staging.keys` khi sinh khóa mới.

    ```sh
    vendor/bin/unica-envseal encrypt -f .env.staging
    vendor/bin/unica-envseal check -f .env.staging
    ```

    Lưu file khóa riêng trong kho bí mật của dự án, loại `*.keys` khỏi Git và cấp quyền đọc cho tài khoản triển khai. Khi lưu khóa ở thư mục khác, truyền `--keys-file /đường/dẫn/tới/khóa` cho các lệnh CLI.

3. Đăng ký sau khi tạo application, trước khi trả về trong `bootstrap/app.php`:

    ```php
    \Unica\EnvSeal\Laravel\EnvSeal::register($app);
    return $app;
    ```

    Với skeleton dùng `Application::configure(...)->create()`, gán kết quả cho `$app` trước khi gọi `register`. Nếu chọn manifest khác, truyền đường dẫn tương đối với thư mục gốc ứng dụng vào tham số thứ hai và dùng cùng file với `--config` của CLI.

4. Tạo config cache trong **release staging mới** bằng `vendor/bin/unica-envseal run -f .env.staging -- php artisan config:cache`. Adapter chỉ ghi `null` vào các vị trí nhạy cảm. Sau khi Laravel nạp config, adapter gán lại giá trị từ môi trường của tiến trình, trước khi các provider khởi tạo. Lệnh từ chối ghi cache nếu cấu hình còn chứa chuỗi secret ở vị trí khác. Với secret rất ngắn, một chuỗi trùng ở cấu hình thông thường cũng có thể khiến kiểm tra này dừng.

5. Bọc tiến trình master PHP-FPM bằng CLI. Trong pool PHP-FPM, khai báo `env[DB_PASSWORD] = $DB_PASSWORD` và tương tự cho từng secret để worker nhận được biến. Chạy cả một request và một queue job trên staging. Khi đổi secret, nạp lại FPM và khởi động lại worker dài hạn.

Đăng ký adapter và xóa cache cũ trong cùng lần chuyển đổi. Laravel nguyên bản có thể ghi thông tin trong config ra `bootstrap/cache/config.php`. Ánh xạ áp dụng cho password/PEM dạng chuỗi trực tiếp. Với cấu hình tự biến đổi secret hoặc chứa credential khác trong DSN, cần khai báo và kiểm tra các nguồn đó trước khi chia sẻ file hoặc cache.

Khi triển khai một bản mới vào thư mục trống sau khi đã đăng ký adapter, script Composer như `artisan package:discover` cũng cần môi trường đã giải mã. Với dự án dùng script Laravel mặc định, cài dependencies trước rồi chạy script bên trong EnvSeal:

```sh
composer install --no-dev --no-scripts --optimize-autoloader
vendor/bin/unica-envseal run -- composer run-script --no-dev post-autoload-dump
vendor/bin/unica-envseal run -- php artisan config:cache
```

Ví dụ trên dùng file mặc định `.env` và `.env.keys`. Nếu dự án có thêm Composer scripts cho deploy, chạy những script đó theo thứ tự của ứng dụng bên trong `vendor/bin/unica-envseal run -- ...`.
