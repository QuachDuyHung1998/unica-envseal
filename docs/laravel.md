# Tích hợp Laravel 13

**Với Acabiz staging**, có thể bắt đầu chỉ với `DB_PASSWORD`. Trong manifest mẫu, giữ `DB_PASSWORD` và các đường dẫn database tương ứng ở cả hai phần `secrets` và `laravel`. Cài Composer adapter và đăng ký trong `bootstrap/app.php` trước khi tạo lại `config:cache`.

1. Cài Composer package từ checkout nội bộ. Ví dụ khi repo ứng dụng nằm cùng cấp với `unica-envseal`:

    ```sh
    composer config repositories.unica-envseal path ../unica-envseal
    composer require 'unica/envseal-laravel:@dev'
    ```

    Với nhiều server, dùng cùng package từ VCS nội bộ khi đã có tag phát hành. Đóng gói `vendor/` theo luồng deploy của dự án.

2. Thêm phần `laravel` vào manifest. Ánh xạ mỗi secret đến **tất cả** đường dẫn config có sử dụng nó, kể cả các connection dùng chung password. Dùng danh sách rỗng cho secret chỉ đọc ngoài config. [Manifest mẫu cho Acabiz](../examples/envseal.laravel.json)

3. Đăng ký sau khi tạo application, trước khi trả về trong `bootstrap/app.php`:

    ```php
    \Unica\EnvSeal\Laravel\EnvSeal::register($app);
    return $app;
    ```

    Với skeleton dùng `Application::configure(...)->create()`, gán kết quả cho `$app` trước khi gọi `register`. Nếu chọn manifest khác, truyền đường dẫn tương đối với thư mục gốc ứng dụng vào tham số thứ hai và dùng cùng file với `--config` của CLI.

4. Tạo config cache trong **release staging mới** bằng `unica-envseal run -f .env.staging -- php artisan config:cache`. Adapter chỉ ghi `null` vào các vị trí nhạy cảm. Sau khi Laravel nạp config, adapter gán lại giá trị từ môi trường của tiến trình, trước khi các provider khởi tạo. Lệnh từ chối ghi cache nếu cấu hình còn chứa chuỗi secret ở vị trí khác. Với secret rất ngắn, một chuỗi trùng ở cấu hình thông thường cũng có thể khiến kiểm tra này dừng.

5. Bọc tiến trình master PHP-FPM bằng CLI. Trong pool PHP-FPM, khai báo `env[DB_PASSWORD] = $DB_PASSWORD` và tương tự cho từng secret để worker nhận được biến. Chạy cả một request và một queue job trên staging. Khi đổi secret, nạp lại FPM và khởi động lại worker dài hạn.

Đăng ký adapter và xóa cache cũ trong cùng lần chuyển đổi. Laravel nguyên bản có thể ghi thông tin trong config ra `bootstrap/cache/config.php`. Ánh xạ áp dụng cho password/PEM dạng chuỗi trực tiếp. Với cấu hình tự biến đổi secret hoặc chứa credential khác trong DSN, cần khai báo và kiểm tra các nguồn đó trước khi chia sẻ file hoặc cache.
