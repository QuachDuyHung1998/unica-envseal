<?php

declare(strict_types=1);

namespace Unica\EnvSeal\Laravel;

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Console\ConfigCacheCommand;
use RuntimeException;

final class EnvSeal
{
    public static function register(Application $app, string $manifest = 'envseal.json'): void
    {
        $file = $app->basePath($manifest);
        $app->afterBootstrapping(LoadConfiguration::class, static function (Application $app) use ($file): void {
            $config = $app->make('config');
            foreach (self::mapping($file) as $name => $paths) {
                $value = self::value($name);
                foreach ($paths as $path) {
                    if (! $config->has($path)) {
                        throw new RuntimeException("Đường dẫn config chưa tồn tại cho {$name}: {$path}");
                    }
                    $config->set($path, $value);
                }
            }
        });

        $app->extend(ConfigCacheCommand::class, static fn ($command, $app) =>
            new ProtectedConfigCacheCommand($app->make('files'), $file));
    }

    public static function mapping(string $file): array
    {
        if (! is_readable($file)) {
            throw new RuntimeException('Không đọc được manifest EnvSeal.');
        }
        $manifest = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);
        $names = $manifest['secrets'] ?? null;
        $mapping = $manifest['laravel'] ?? null;
        if (! is_array($names) || ! array_is_list($names) || $names === [] || ! is_array($mapping)) {
            throw new RuntimeException('Manifest cần có secrets và laravel.');
        }
        $seen = [];
        foreach ($names as $name) {
            if (! is_string($name) || ! preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/D', $name) ||
                ! isset($mapping[$name]) || ! is_array($mapping[$name]) || ! array_is_list($mapping[$name])) {
                throw new RuntimeException('Mỗi secret cần một danh sách đường dẫn config trong laravel.');
            }
            foreach ($mapping[$name] as $path) {
                if (! is_string($path) || $path === '' || isset($seen[$path])) {
                    throw new RuntimeException("Đường dẫn config cho {$name} trống hoặc trùng.");
                }
                $seen[$path] = true;
            }
        }
        if (count($names) !== count(array_unique($names)) || array_diff(array_keys($mapping), $names)) {
            throw new RuntimeException('Danh sách biến giữa secrets và laravel không khớp.');
        }
        return $mapping;
    }

    public static function value(string $name): string
    {
        $value = getenv($name);
        if ($value === false || $value === '' || str_starts_with($value, 'encrypted:')) {
            throw new RuntimeException("Thiếu giá trị runtime của {$name}. Kiểm tra lệnh khởi động EnvSeal.");
        }
        return $value;
    }
}
