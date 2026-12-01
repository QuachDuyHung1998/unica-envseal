<?php

declare(strict_types=1);

namespace Unica\EnvSeal\Laravel;

use Illuminate\Filesystem\Filesystem;
use Illuminate\Foundation\Console\ConfigCacheCommand;
use Illuminate\Support\Arr;
use RuntimeException;

final class ProtectedConfigCacheCommand extends ConfigCacheCommand
{
    public function __construct(Filesystem $files, private readonly string $manifest)
    {
        parent::__construct($files);
    }

    protected function getFreshConfiguration(): array
    {
        $config = parent::getFreshConfiguration();
        $secrets = [];
        foreach (EnvSeal::mapping($this->manifest) as $name => $paths) {
            foreach ($paths as $path) {
                Arr::set($config, $path, null);
            }
            $secrets[$name] = EnvSeal::value($name);
        }

        // Chặn ghi cache nếu một provider hoặc cấu hình khác đã sao chép secret sang vị trí ngoài danh sách.
        $snapshot = serialize($config);
        foreach ($secrets as $name => $value) {
            if (str_contains($snapshot, $value)) {
                throw new RuntimeException("Cấu hình còn chứa giá trị {$name} ngoài danh sách ánh xạ.");
            }
        }
        return $config;
    }
}
