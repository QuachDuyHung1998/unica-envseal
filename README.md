# Unica EnvSeal

Unica EnvSeal mã hóa password và private key trong file env. Mỗi dự án và môi trường giữ khóa riêng. Repo này cung cấp CLI và bộ tích hợp Laravel 13. CLI dùng thư viện chính thức [dotenvx primitives](https://github.com/dotenvx/primitives) và đọc được giá trị có định dạng `encrypted:` của dotenvx.

## Làm thử trên Mac trong 5 phút

Ví dụ này dùng password giả để bạn xem hai việc diễn ra ở hai thời điểm khác nhau. Bạn chạy `encrypt` khi thêm hoặc đổi password. Mỗi lần ứng dụng khởi động, `run` đọc file đã mã hóa, dùng khóa của môi trường đó để mở và truyền password vào tiến trình ứng dụng.

### 1. Mở Terminal tại thư mục `unica-envseal`

Trong VS Code, nhấp chuột phải vào thư mục **unica-envseal** và chọn **Open in Integrated Terminal**. Trên máy Mac Apple Silicon đã có bản build trong `dist/`, chạy:

```sh
export PATH="$PWD/dist/darwin-arm64:$PATH"
unica-envseal --version
```

Kết quả mong đợi là `0.1.0`. Giữ nguyên tab Terminal này cho các bước tiếp theo.

### 2. Tạo một dự án giả có một password

Dán cả khối lệnh sau. `mktemp -d` tạo một thư mục mới mỗi lần thử. Hai file bên dưới chỉ được tạo trong thư mục đó.

```sh
envseal_demo_dir=$(mktemp -d) && cd "$envseal_demo_dir" || exit 1
pwd
cat > envseal.json <<'JSON'
{ "secrets": ["DB_PASSWORD"] }
JSON

cat > .env.demo <<'ENV'
APP_NAME=demo
DB_PASSWORD="mat-khau-demo-123"
ENV
```

`envseal.json` trả lời câu hỏi **biến nào cần mã hóa?** Ở đây chỉ có `DB_PASSWORD`. File `.env.demo` đóng vai trò file cấu hình của dự án. `APP_NAME` vẫn đọc được sau khi mã hóa.

### 3. Mã hóa và xem kết quả

```sh
unica-envseal encrypt -f .env.demo
ls -a
grep -o 'encrypted:' .env.demo
```

`-f .env.demo` chọn file cần xử lý. `encrypt` cập nhật ngay file đó. Lệnh cuối chỉ in `encrypted:`, giúp bạn nhìn thấy dấu hiệu của bản mã. Thư mục lúc này có ba file:

| File | Bạn dùng để làm gì? |
|---|---|
| `envseal.json` | Lưu tên biến cần bảo vệ trong repo ứng dụng. |
| `.env.demo` | Chứa password đã mã hóa và khóa công khai. Với dự án thật, đây là loại file có thể sao lưu lên Drive sau khi rà mọi biến nhạy cảm. |
| `.env.demo.keys` | Chứa **khóa giải mã của EnvSeal**. Cất bản phục hồi trong password manager của dự án và cấp riêng cho server. Ai có cả file này và file env đều có thể khôi phục password. |

### 4. Cho ứng dụng dùng password

```sh
unica-envseal check -f .env.demo
unica-envseal run -f .env.demo -- php -r '
    if (getenv("DB_PASSWORD") !== "mat-khau-demo-123") exit(1);
    echo "PHP đã nhận đúng mật khẩu\n";
'
```

Bạn sẽ thấy `OK: 1 secret đã mã hóa và giải mã được.` rồi `PHP đã nhận đúng mật khẩu`. Trong ví dụ, đoạn sau `--` là một chương trình PHP kiểm tra password. Khi triển khai, bạn đặt **lệnh khởi động thật của ứng dụng** ở đúng vị trí đó. File `.env.demo` vẫn chứa bản mã sau khi chương trình kết thúc.

Nếu muốn thử Node.js trên cùng dữ liệu, chạy thêm:

```sh
unica-envseal run -f .env.demo -- node -e '
    if (process.env.DB_PASSWORD !== "mat-khau-demo-123") process.exit(1);
    console.log("Node đã nhận đúng mật khẩu");
'
```

### 5. Thử thêm private key nhiều dòng

Tiếp tục **trong thư mục demo ở bước 2**. Khối này tạo một khóa PEM thử nghiệm bằng OpenSSL, thêm tên biến vào danh sách, rồi mã hóa bằng chính khóa EnvSeal đã tạo ở bước 3. Chạy khối này một lần cho mỗi thư mục demo.

```sh
cat > envseal.json <<'JSON'
{ "secrets": ["DB_PASSWORD", "JWT_PRIVATE_KEY"] }
JSON

{
  printf 'JWT_PRIVATE_KEY="'
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256
  printf '"\n'
} >> .env.demo

unica-envseal encrypt -f .env.demo
unica-envseal check -f .env.demo
unica-envseal run -f .env.demo -- php -r '
    if (openssl_pkey_get_private(getenv("JWT_PRIVATE_KEY")) === false) exit(1);
    echo "PHP đã đọc được PEM\n";
'
```

Kết quả mong đợi là `OK: 2 secret đã mã hóa và giải mã được.` và `PHP đã đọc được PEM`. **JWT_PRIVATE_KEY** là khóa ứng dụng dùng để ký. **.env.demo.keys** là file khóa EnvSeal dùng để mở cả password lẫn PEM.

### Từ ví dụ sang dự án thật

- **Làm một lần cho mỗi dự án và môi trường.** Cài CLI trên máy chạy ứng dụng. Đặt `envseal.json` ở thư mục gốc của repo ứng dụng. Chọn đúng file env của môi trường và tạo khóa riêng tại đó. Cấu hình lệnh khởi động dịch vụ đi qua `unica-envseal run`.
- **Với Acabiz staging**, có thể bắt đầu chỉ với `DB_PASSWORD`. Trong manifest mẫu, giữ `DB_PASSWORD` và các đường dẫn database tương ứng ở cả hai phần `secrets` và `laravel`. Cài Composer adapter và đăng ký trong `bootstrap/app.php` trước khi tạo lại `config:cache`. Các lệnh cụ thể cùng cấu hình PHP-FPM nằm trong phần Laravel bên dưới. [Manifest mẫu](examples/envseal.laravel.json)
- **Khi đổi password**, cập nhật password tại dịch vụ đích và thay giá trị biến tương ứng trong file env theo quy trình deploy của dự án. Chạy lại `encrypt`, `check`, rồi khởi động lại tiến trình sử dụng nó. Với Laravel, nhớ cả PHP-FPM và queue worker. Các dự án khác tiếp tục dùng khóa riêng của chúng.

Nếu server dùng file `.env`, bỏ tùy chọn `-f` hoặc dùng `-f .env`. Tùy chọn này chọn file cho EnvSeal. Các biến thông thường như `DB_HOST` vẫn do ứng dụng hoặc hạ tầng nạp theo cách đang dùng.

## Cài CLI trên máy chạy ứng dụng

**Máy chủ PHP hoặc Node.js** dùng gói thực thi phù hợp trong `dist/`. Ví dụ với Linux x86-64 dùng glibc, đặt file nén và checksum từ bản phát hành đã duyệt trong cùng thư mục rồi chạy:

```sh
shasum -a 256 -c unica-envseal-0.1.0-linux-x64.tar.gz.sha256
tar -xzf unica-envseal-0.1.0-linux-x64.tar.gz
install -d "$HOME/.local/bin"
install -m 0755 unica-envseal "$HOME/.local/bin/unica-envseal"
export PATH="$HOME/.local/bin:$PATH"
unica-envseal --version
```

Trên Linux có thể dùng `sha256sum -c`. Với Linux ARM64 hoặc macOS Apple Silicon, chọn gói `linux-arm64` hoặc `darwin-arm64`. Các binary này đã chứa runtime. Dùng đường dẫn tuyệt đối trong cấu hình dịch vụ nếu tài khoản chạy dịch vụ có PATH khác.

**Máy có Node.js 24+** có thể cài gói npm đi kèm. Tarball đã chứa phụ thuộc runtime.

```sh
npm install --global --offline --ignore-scripts ./dist/unica-envseal-0.1.0.tgz
```

## Cấu hình cho từng dự án

1. Trong repo ứng dụng, tạo `envseal.json`. Commit file này vì nó chỉ liệt kê **tên** biến. Mỗi biến đã khai báo cần có đúng một giá trị khác rỗng trong file env.

    ```json
    { "secrets": ["DB_PASSWORD", "JWT_PRIVATE_KEY"] }
    ```

2. Trong file env hiện có, giữ password dưới dạng chuỗi literal. Bao toàn bộ PEM nhiều dòng, kể cả dòng kết thúc, trong một cặp dấu nháy. Nếu ứng dụng hiện đọc đường dẫn tới file PEM, hãy xác nhận thư viện chấp nhận nội dung PEM trước khi đổi cấu hình.

3. Mã hóa, kiểm tra rồi bọc lệnh khởi động hiện có:

    ```sh
    unica-envseal encrypt -f .env.staging
    unica-envseal check -f .env.staging
    unica-envseal run -f .env.staging -- node dist/main.js
    ```

Lần đầu, CLI ghi khóa công khai vào `.env.staging` và tạo `.env.staging.keys` với quyền `0600`. Chạy lại `encrypt` giữ nguyên các giá trị đã mã hóa. `check` xác nhận từng secret có bản mã và khóa hiện tại mở được. `run` kiểm tra trước khi khởi động ứng dụng và truyền nguyên văn các secret, kể cả ký tự `$`, dấu cách và xuống dòng. CLI chỉ cấp những biến trong `secrets`. Các biến thông thường tiếp tục đi theo cơ chế cấu hình của ứng dụng hoặc hạ tầng.

Các tùy chọn chung là `-f/--file` (mặc định `.env`), `--config` (mặc định `envseal.json`) và `--keys-file` (mặc định tên file env kèm `.keys`). Ví dụ:

```sh
unica-envseal check -f .env.production --keys-file /run/secrets/acabiz-envseal.keys
```

Hạ tầng cũng có thể cấp khóa bằng biến `DOTENV_PRIVATE_KEY` cho `.env` hoặc `DOTENV_PRIVATE_KEY_PRODUCTION` cho `.env.production`. Khóa được cấp qua môi trường có ưu tiên cao hơn file khóa. CLI loại các biến khóa giải mã dotenvx khỏi môi trường truyền cho ứng dụng. Tài khoản có quyền đọc file khóa trên máy vẫn có thể sử dụng khóa đó.

## Tích hợp theo framework

| Nền tảng | Cách sử dụng |
| --- | --- |
| NestJS | Bọc lệnh chạy ứng dụng bằng `unica-envseal run -- node dist/main.js`. Service đọc giá trị bằng `ConfigService.getOrThrow('DB_PASSWORD')`. |
| Nuxt chạy Nitro | Khai báo `runtimeConfig: { jwtPrivateKey: '' }`, thêm `NUXT_JWT_PRIVATE_KEY` vào manifest. Bọc `node .output/server/index.mjs`. Đọc `useRuntimeConfig(event).jwtPrivateKey` trong `server/`. |
| Next.js chạy Node | Bọc `npm run start` hoặc `node .next/standalone/server.js`. Đọc `process.env.JWT_PRIVATE_KEY` ở Route Handler hoặc module server-only khi xử lý request. |
| Laravel 13 | Cài adapter bên dưới và bọc tiến trình PHP-FPM, các lệnh Artisan, worker, Horizon và scheduler dùng secret. |

EnvSeal từ chối tên secret bắt đầu bằng `NUXT_PUBLIC_` hoặc `NEXT_PUBLIC_`. Khi build Nuxt/Next, chỉ cung cấp những giá trị public cần cho frontend. Với site tĩnh, chuyển thao tác cần private key về API. Với hosting serverless quản lý entrypoint, dùng kho secret runtime của nền tảng. [Nuxt Runtime Config](https://nuxt.com/docs/4.x/guide/going-further/runtime-config) · [Next.js Environment Variables](https://nextjs.org/docs/app/guides/environment-variables)

### Laravel và config cache

1. Cài Composer package từ checkout nội bộ. Ví dụ khi repo ứng dụng nằm cùng cấp với `unica-envseal`:

    ```sh
    composer config repositories.unica-envseal path ../unica-envseal
    composer require 'unica/envseal-laravel:@dev'
    ```

    Với nhiều server, dùng cùng package từ VCS nội bộ sau khi repo có remote và tag. Đóng gói `vendor/` theo luồng deploy của dự án.

2. Thêm phần `laravel` vào manifest. Ánh xạ mỗi secret đến **tất cả** đường dẫn config có sử dụng nó, kể cả các connection dùng chung password. Dùng danh sách rỗng cho secret chỉ đọc ngoài config. [Manifest mẫu cho Acabiz](examples/envseal.laravel.json)

3. Đăng ký sau khi tạo application, trước khi trả về trong `bootstrap/app.php`:

    ```php
    \Unica\EnvSeal\Laravel\EnvSeal::register($app);
    return $app;
    ```

    Với skeleton dùng `Application::configure(...)->create()`, gán kết quả cho `$app` trước khi gọi `register`. Nếu chọn manifest khác, truyền đường dẫn tương đối với thư mục gốc ứng dụng vào tham số thứ hai và dùng cùng file với `--config` của CLI.

4. Tạo config cache trong **release staging mới** bằng `unica-envseal run -f .env.staging -- php artisan config:cache`. Adapter chỉ ghi `null` vào các vị trí nhạy cảm. Sau khi Laravel nạp config, adapter gán lại giá trị từ môi trường của tiến trình, trước khi các provider khởi tạo. Lệnh từ chối ghi cache nếu cấu hình còn chứa chuỗi secret ở vị trí khác. Với secret rất ngắn, một chuỗi trùng ở cấu hình thông thường cũng có thể khiến kiểm tra này dừng.

5. Bọc tiến trình master PHP-FPM bằng CLI. Trong pool PHP-FPM, khai báo `env[DB_PASSWORD] = $DB_PASSWORD` và tương tự cho từng secret để worker nhận được biến. Chạy cả một request và một queue job trên staging. Khi đổi secret, nạp lại FPM và khởi động lại worker dài hạn.

Đăng ký adapter và xóa cache cũ trong cùng lần chuyển đổi. Laravel nguyên bản có thể ghi thông tin trong config ra `bootstrap/cache/config.php`. Ánh xạ áp dụng cho password/PEM dạng chuỗi trực tiếp. Với cấu hình tự biến đổi secret hoặc chứa credential khác trong DSN, cần khai báo và kiểm tra các nguồn đó trước khi chia sẻ file hoặc cache.

## Sao lưu và phục hồi

- Lưu bản env đã mã hóa lên Google Drive có giới hạn quyền sau khi rà các biến nhạy cảm ngoài manifest. Giữ khóa khôi phục riêng trong password manager của dự án. Đưa file env, file khóa và PEM thật vào danh sách Git bỏ qua của **repo ứng dụng**.
- Phục hồi bằng đúng phiên bản file env và khóa tương ứng, chạy `check`, sau đó thử một thao tác có dùng secret. Khi thay password ở nhà cung cấp, cập nhật cả giá trị trong môi trường đích trước khi reload ứng dụng.
- Để đổi khóa giải mã, chuẩn bị file env mới từ nguồn secret gốc trong vị trí riêng với quyền hạn chế, chạy `encrypt` với file khóa mới riêng biệt, thử `check` và ứng dụng rồi chuyển sang bộ mới. Giữ bản phục hồi của bộ trước theo chính sách dự án.
- Khi `encrypt` bị ngắt bất thường, file `.envseal.lock` có thể còn tồn tại. Xác nhận không còn tiến trình đang mã hóa file đó trước khi dọn khóa ghi và thử lại.

## Phát triển và đóng gói

```sh
npm ci
npm test
npm run build
npm pack --pack-destination dist
```

Bộ test dùng PHP CLI có OpenSSL và Node.js. Để chạy thêm test Laravel 13 thật và tương thích hai chiều với CLI dotenvx, đặt `ENVSEAL_LARAVEL_AUTOLOAD` thành đường dẫn tuyệt đối tới `vendor/autoload.php` và `ENVSEAL_DOTENVX` thành đường dẫn tới binary dotenvx. Biến `ENVSEAL_TEST_CLI` cho phép chạy cùng bộ test trên binary đã build hoặc bản đã cài.

Build binary dùng Node.js 26 có `--build-sea`. File nén và checksum theo phiên bản nằm trong `dist/`. Có thể cross-build bằng `npm run build -- linux-x64 /path/to/linux-x64/bin/node` hoặc tương tự cho `linux-arm64`. Dùng runtime đích cùng phiên bản Node với máy build và giữ file LICENSE gốc bên cạnh thư mục bin. [Node.js Single Executable Applications](https://nodejs.org/api/single-executable-applications.html)
