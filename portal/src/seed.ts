import type {
  AiLangItem,
  AiPromptItem,
  ApiKeyRecord,
  PlatformArch,
  PlatformOS,
  PortalEnv,
  PortalState,
  VersionCatalogItem
} from './types'

const NOW = '2026-12-02T00:00:00.000Z'

interface SeedVersionInput {
  app: string
  os: PlatformOS
  arch: PlatformArch
  version: string
  mVersion: string
  url: string
  notes?: string
}

function makeVersion(item: SeedVersionInput): VersionCatalogItem {
  return {
    id: `${item.app}-${item.os}-${item.arch}-${item.version}`.replace(/[^a-zA-Z0-9._-]/g, '_'),
    app: item.app,
    os: item.os,
    arch: item.arch,
    version: item.version,
    mVersion: item.mVersion,
    url: item.url,
    notes: item.notes,
    enabled: true,
    updatedAt: NOW
  }
}

const RAW_VERSIONS: SeedVersionInput[] = [
  // Caddy
  {
    app: 'caddy',
    os: 'linux',
    arch: 'x86',
    version: '2.9.1',
    mVersion: '2.9',
    url: 'https://github.com/caddyserver/caddy/releases/download/v2.9.1/caddy_2.9.1_linux_amd64.tar.gz'
  },
  {
    app: 'caddy',
    os: 'linux',
    arch: 'arm',
    version: '2.9.1',
    mVersion: '2.9',
    url: 'https://github.com/caddyserver/caddy/releases/download/v2.9.1/caddy_2.9.1_linux_arm64.tar.gz'
  },
  {
    app: 'caddy',
    os: 'linux',
    arch: 'x86',
    version: '2.8.4',
    mVersion: '2.8',
    url: 'https://github.com/caddyserver/caddy/releases/download/v2.8.4/caddy_2.8.4_linux_amd64.tar.gz'
  },
  {
    app: 'caddy',
    os: 'mac',
    arch: 'arm',
    version: '2.9.1',
    mVersion: '2.9',
    url: 'https://github.com/caddyserver/caddy/releases/download/v2.9.1/caddy_2.9.1_mac_arm64.tar.gz'
  },
  {
    app: 'caddy',
    os: 'mac',
    arch: 'x86',
    version: '2.9.1',
    mVersion: '2.9',
    url: 'https://github.com/caddyserver/caddy/releases/download/v2.9.1/caddy_2.9.1_mac_amd64.tar.gz'
  },
  {
    app: 'caddy',
    os: 'win',
    arch: 'x86',
    version: '2.9.1',
    mVersion: '2.9',
    url: 'https://github.com/caddyserver/caddy/releases/download/v2.9.1/caddy_2.9.1_windows_amd64.zip'
  },

  // Apache
  {
    app: 'apache',
    os: 'win',
    arch: 'x86',
    version: '2.4.63',
    mVersion: '2.4',
    url: 'https://www.apachelounge.com/download/VS17/binaries/httpd-2.4.63-250207-win64-VS17.zip'
  },
  {
    app: 'apache',
    os: 'win',
    arch: 'x86',
    version: '2.4.62',
    mVersion: '2.4',
    url: 'https://www.apachelounge.com/download/VS17/binaries/httpd-2.4.62-240904-win64-VS17.zip'
  },
  {
    app: 'apache',
    os: 'linux',
    arch: 'x86',
    version: '2.4.63',
    mVersion: '2.4',
    url: 'https://archive.apache.org/dist/httpd/httpd-2.4.63.tar.gz'
  },
  {
    app: 'apache',
    os: 'mac',
    arch: 'arm',
    version: '2.4.63',
    mVersion: '2.4',
    url: 'https://archive.apache.org/dist/httpd/httpd-2.4.63.tar.gz'
  },

  // Nginx
  {
    app: 'nginx',
    os: 'linux',
    arch: 'x86',
    version: '1.27.4',
    mVersion: '1.27',
    url: 'https://nginx.org/download/nginx-1.27.4.tar.gz'
  },
  {
    app: 'nginx',
    os: 'linux',
    arch: 'x86',
    version: '1.26.3',
    mVersion: '1.26',
    url: 'https://nginx.org/download/nginx-1.26.3.tar.gz'
  },
  {
    app: 'nginx',
    os: 'win',
    arch: 'x86',
    version: '1.27.4',
    mVersion: '1.27',
    url: 'https://nginx.org/download/nginx-1.27.4.zip'
  },
  {
    app: 'nginx',
    os: 'win',
    arch: 'x86',
    version: '1.26.3',
    mVersion: '1.26',
    url: 'https://nginx.org/download/nginx-1.26.3.zip'
  },

  // PHP (static-php FPM/CLI & Windows)
  {
    app: 'php',
    os: 'linux',
    arch: 'x86',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.4.4-fpm-linux-x86_64.tar.gz'
  },
  {
    app: 'php',
    os: 'linux',
    arch: 'x86',
    version: '8.3.17',
    mVersion: '8.3',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.3.17-fpm-linux-x86_64.tar.gz'
  },
  {
    app: 'php',
    os: 'linux',
    arch: 'x86',
    version: '8.2.27',
    mVersion: '8.2',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.2.27-fpm-linux-x86_64.tar.gz'
  },
  {
    app: 'php',
    os: 'linux',
    arch: 'x86',
    version: '8.1.31',
    mVersion: '8.1',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.1.31-fpm-linux-x86_64.tar.gz'
  },
  {
    app: 'php',
    os: 'linux',
    arch: 'arm',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.4.4-fpm-linux-aarch64.tar.gz'
  },
  {
    app: 'php',
    os: 'linux',
    arch: 'arm',
    version: '8.3.17',
    mVersion: '8.3',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.3.17-fpm-linux-aarch64.tar.gz'
  },
  {
    app: 'php',
    os: 'mac',
    arch: 'arm',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.4.4-fpm-macos-aarch64.tar.gz'
  },
  {
    app: 'php',
    os: 'mac',
    arch: 'x86',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://dl.static-php.dev/static-php-cli/bulk/php-8.4.4-fpm-macos-x86_64.tar.gz'
  },
  {
    app: 'php',
    os: 'win',
    arch: 'x86',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://windows.php.net/downloads/releases/php-8.4.4-nts-Win32-vs17-x64.zip'
  },
  {
    app: 'php',
    os: 'win',
    arch: 'x86',
    version: '8.3.17',
    mVersion: '8.3',
    url: 'https://windows.php.net/downloads/releases/php-8.3.17-nts-Win32-vs16-x64.zip'
  },

  // FrankenPHP
  {
    app: 'frankenphp',
    os: 'linux',
    arch: 'x86',
    version: '1.4.4',
    mVersion: '1.4',
    url: 'https://github.com/dunglas/frankenphp/releases/download/v1.4.4/frankenphp-linux-x86_64'
  },
  {
    app: 'frankenphp',
    os: 'linux',
    arch: 'arm',
    version: '1.4.4',
    mVersion: '1.4',
    url: 'https://github.com/dunglas/frankenphp/releases/download/v1.4.4/frankenphp-linux-aarch64'
  },

  // Databases & Caches
  {
    app: 'mysql',
    os: 'win',
    arch: 'x86',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://dev.mysql.com/get/Downloads/MySQL-8.4/mysql-8.4.4-winx64.zip'
  },
  {
    app: 'mysql',
    os: 'linux',
    arch: 'x86',
    version: '8.4.4',
    mVersion: '8.4',
    url: 'https://dev.mysql.com/get/Downloads/MySQL-8.4/mysql-8.4.4-linux-glibc2.28-x86_64.tar.xz'
  },
  {
    app: 'mariadb',
    os: 'win',
    arch: 'x86',
    version: '11.4.5',
    mVersion: '11.4',
    url: 'https://dlm.mariadb.com/4029916/MariaDB/mariadb-11.4.5/winx64-packages/mariadb-11.4.5-winx64.zip'
  },
  {
    app: 'mariadb',
    os: 'linux',
    arch: 'x86',
    version: '11.4.5',
    mVersion: '11.4',
    url: 'https://dlm.mariadb.com/4029916/MariaDB/mariadb-11.4.5/bintar-linux-systemd-x86_64/mariadb-11.4.5-linux-systemd-x86_64.tar.gz'
  },
  {
    app: 'postgresql',
    os: 'win',
    arch: 'x86',
    version: '17.4',
    mVersion: '17',
    url: 'https://get.enterprisedb.com/postgresql/postgresql-17.4-1-windows-x64-binaries.zip'
  },
  {
    app: 'postgresql',
    os: 'linux',
    arch: 'x86',
    version: '17.4',
    mVersion: '17',
    url: 'https://ftp.postgresql.org/pub/source/v17.4/postgresql-17.4.tar.gz'
  },
  {
    app: 'mongodb',
    os: 'linux',
    arch: 'x86',
    version: '8.0.5',
    mVersion: '8.0',
    url: 'https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2404-8.0.5.tgz'
  },
  {
    app: 'mongodb',
    os: 'win',
    arch: 'x86',
    version: '8.0.5',
    mVersion: '8.0',
    url: 'https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-8.0.5.zip'
  },
  {
    app: 'redis',
    os: 'linux',
    arch: 'x86',
    version: '7.4.2',
    mVersion: '7.4',
    url: 'https://github.com/redis/redis/archive/refs/tags/7.4.2.tar.gz'
  },
  {
    app: 'redis',
    os: 'win',
    arch: 'x86',
    version: '7.4.2',
    mVersion: '7.4',
    url: 'https://github.com/redis-windows/redis-windows/releases/download/7.4.2/Redis-7.4.2-Windows-x64-msys2.zip'
  },
  {
    app: 'memcached',
    os: 'linux',
    arch: 'x86',
    version: '1.6.34',
    mVersion: '1.6',
    url: 'https://memcached.org/files/memcached-1.6.34.tar.gz'
  },
  {
    app: 'elasticsearch',
    os: 'linux',
    arch: 'x86',
    version: '8.17.2',
    mVersion: '8.17',
    url: 'https://artifacts.elastic.co/downloads/elasticsearch/elasticsearch-8.17.2-linux-x86_64.tar.gz'
  },
  {
    app: 'clickhouse',
    os: 'linux',
    arch: 'x86',
    version: '25.1.5.31',
    mVersion: '25.1',
    url: 'https://github.com/ClickHouse/ClickHouse/releases/download/v25.1.5.31-stable/clickhouse-common-static-25.1.5.31-amd64.tgz'
  },
  {
    app: 'neo4j',
    os: 'linux',
    arch: 'x86',
    version: '5.26.2',
    mVersion: '5.26',
    url: 'https://dist.neo4j.org/neo4j-community-5.26.2-unix.tar.gz'
  },
  {
    app: 'rabbitmq',
    os: 'linux',
    arch: 'x86',
    version: '4.0.6',
    mVersion: '4.0',
    url: 'https://github.com/rabbitmq/rabbitmq-server/releases/download/v4.0.6/rabbitmq-server-generic-unix-4.0.6.tar.xz'
  },

  // Runtimes & Build Tools
  {
    app: 'golang',
    os: 'linux',
    arch: 'x86',
    version: '1.24.0',
    mVersion: '1.24',
    url: 'https://go.dev/dl/go1.24.0.linux-amd64.tar.gz'
  },
  {
    app: 'golang',
    os: 'win',
    arch: 'x86',
    version: '1.24.0',
    mVersion: '1.24',
    url: 'https://go.dev/dl/go1.24.0.windows-amd64.zip'
  },
  {
    app: 'python',
    os: 'linux',
    arch: 'x86',
    version: '3.13.2',
    mVersion: '3.13',
    url: 'https://www.python.org/ftp/python/3.13.2/Python-3.13.2.tgz'
  },
  {
    app: 'java',
    os: 'linux',
    arch: 'x86',
    version: '21.0.6',
    mVersion: '21',
    url: 'https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse'
  },
  {
    app: 'rust',
    os: 'linux',
    arch: 'x86',
    version: '1.85.0',
    mVersion: '1.85',
    url: 'https://static.rust-lang.org/dist/rust-1.85.0-x86_64-unknown-linux-gnu.tar.xz'
  },
  {
    app: 'deno',
    os: 'linux',
    arch: 'x86',
    version: '2.2.2',
    mVersion: '2.2',
    url: 'https://github.com/denoland/deno/releases/download/v2.2.2/deno-x86_64-unknown-linux-gnu.zip'
  },
  {
    app: 'bun',
    os: 'linux',
    arch: 'x86',
    version: '1.2.4',
    mVersion: '1.2',
    url: 'https://github.com/oven-sh/bun/releases/download/bun-v1.2.4/bun-linux-x64.zip'
  },
  {
    app: 'composer',
    os: 'linux',
    arch: 'x86',
    version: '2.8.6',
    mVersion: '2.8',
    url: 'https://getcomposer.org/download/2.8.6/composer.phar'
  },
  {
    app: 'gradle',
    os: 'linux',
    arch: 'x86',
    version: '8.12.1',
    mVersion: '8.12',
    url: 'https://services.gradle.org/distributions/gradle-8.12.1-bin.zip'
  },
  {
    app: 'maven',
    os: 'linux',
    arch: 'x86',
    version: '3.9.9',
    mVersion: '3.9',
    url: 'https://archive.apache.org/dist/maven/maven-3/3.9.9/binaries/apache-maven-3.9.9-bin.tar.gz'
  },
  {
    app: 'tomcat',
    os: 'linux',
    arch: 'x86',
    version: '11.0.4',
    mVersion: '11',
    url: 'https://archive.apache.org/dist/tomcat/tomcat-11/v11.0.4/bin/apache-tomcat-11.0.4.tar.gz'
  },
  {
    app: 'ruby',
    os: 'linux',
    arch: 'x86',
    version: '3.4.2',
    mVersion: '3.4',
    url: 'https://cache.ruby-lang.org/pub/ruby/3.4/ruby-3.4.2.tar.gz'
  },
  {
    app: 'perl',
    os: 'linux',
    arch: 'x86',
    version: '5.40.1',
    mVersion: '5.40',
    url: 'https://www.cpan.org/src/5.0/perl-5.40.1.tar.gz'
  },
  {
    app: 'erlang',
    os: 'linux',
    arch: 'x86',
    version: '27.2.4',
    mVersion: '27',
    url: 'https://github.com/erlang/otp/releases/download/OTP-27.2.4/otp_src_27.2.4.tar.gz'
  },
  {
    app: 'zig',
    os: 'linux',
    arch: 'x86',
    version: '0.13.0',
    mVersion: '0.13',
    url: 'https://ziglang.org/download/0.13.0/zig-linux-x86_64-0.13.0.tar.xz'
  },

  // Utilities, Search, Storage, AI & Tunnels
  {
    app: 'mkcert',
    os: 'linux',
    arch: 'x86',
    version: '1.4.4',
    mVersion: '1.4',
    url: 'https://github.com/FiloSottile/mkcert/releases/download/v1.4.4/mkcert-v1.4.4-linux-amd64'
  },
  {
    app: 'mailpit',
    os: 'linux',
    arch: 'x86',
    version: '1.22.3',
    mVersion: '1.22',
    url: 'https://github.com/axllent/mailpit/releases/download/v1.22.3/mailpit-linux-amd64.tar.gz'
  },
  {
    app: 'minio',
    os: 'linux',
    arch: 'x86',
    version: '2025-02-18',
    mVersion: '2025',
    url: 'https://dl.min.io/server/minio/release/linux-amd64/minio'
  },
  {
    app: 'meilisearch',
    os: 'linux',
    arch: 'x86',
    version: '1.13.0',
    mVersion: '1.13',
    url: 'https://github.com/meilisearch/meilisearch/releases/download/v1.13.0/meilisearch-linux-amd64'
  },
  {
    app: 'qdrant',
    os: 'linux',
    arch: 'x86',
    version: '1.13.4',
    mVersion: '1.13',
    url: 'https://github.com/qdrant/qdrant/releases/download/v1.13.4/qdrant-x86_64-unknown-linux-gnu.tar.gz'
  },
  {
    app: 'typesense',
    os: 'linux',
    arch: 'x86',
    version: '28.0',
    mVersion: '28',
    url: 'https://dl.typesense.org/releases/28.0/typesense-server-28.0-linux-amd64.tar.gz'
  },
  {
    app: 'zincsearch',
    os: 'linux',
    arch: 'x86',
    version: '0.4.10',
    mVersion: '0.4',
    url: 'https://github.com/zincsearch/zincsearch/releases/download/v0.4.10/zincsearch_0.4.10_linux_x86_64.tar.gz'
  },
  {
    app: 'consul',
    os: 'linux',
    arch: 'x86',
    version: '1.20.4',
    mVersion: '1.20',
    url: 'https://releases.hashicorp.com/consul/1.20.4/consul_1.20.4_linux_amd64.zip'
  },
  {
    app: 'etcd',
    os: 'linux',
    arch: 'x86',
    version: '3.5.18',
    mVersion: '3.5',
    url: 'https://github.com/etcd-io/etcd/releases/download/v3.5.18/etcd-v3.5.18-linux-amd64.tar.gz'
  },
  {
    app: 'r-nacos',
    os: 'linux',
    arch: 'x86',
    version: '0.6.4',
    mVersion: '0.6',
    url: 'https://github.com/nacos-group/r-nacos/releases/download/v0.6.4/rnacos-x86_64-unknown-linux-gnu.tar.gz'
  },
  {
    app: 'cloudflare-tunnel',
    os: 'linux',
    arch: 'x86',
    version: '2025.2.1',
    mVersion: '2025.2',
    url: 'https://github.com/cloudflare/cloudflared/releases/download/2025.2.1/cloudflared-linux-amd64'
  },
  {
    app: 'roadrunner',
    os: 'linux',
    arch: 'x86',
    version: '2025.1.0',
    mVersion: '2025.1',
    url: 'https://github.com/roadrunner-server/roadrunner/releases/download/v2025.1.0/roadrunner-2025.1.0-linux-amd64.tar.gz'
  },
  {
    app: 'swoole-cli',
    os: 'linux',
    arch: 'x86',
    version: '6.0.1',
    mVersion: '6.0',
    url: 'https://github.com/swoole/swoole-src/releases/download/v6.0.1/swoole-cli-v6.0.1-linux-x64.tar.xz'
  },
  {
    app: 'temporal',
    os: 'linux',
    arch: 'x86',
    version: '1.26.2',
    mVersion: '1.26',
    url: 'https://github.com/temporalio/temporal/releases/download/v1.26.2/temporal_1.26.2_linux_amd64.tar.gz'
  },
  {
    app: 'temporal-cli',
    os: 'linux',
    arch: 'x86',
    version: '1.2.0',
    mVersion: '1.2',
    url: 'https://github.com/temporalio/cli/releases/download/v1.2.0/temporal_cli_1.2.0_linux_amd64.tar.gz'
  },
  {
    app: 'rustfs',
    os: 'linux',
    arch: 'x86',
    version: '0.1.0',
    mVersion: '0.1',
    url: 'https://github.com/rustfs/rustfs/releases/latest/download/rustfs-linux-x86_64.tar.gz'
  },
  {
    app: 'numa',
    os: 'linux',
    arch: 'x86',
    version: '1.0.0',
    mVersion: '1.0',
    url: 'https://github.com/kangpcode/phoenixserv/releases/latest'
  },
  {
    app: 'cliproxyapi',
    os: 'linux',
    arch: 'x86',
    version: '1.0.0',
    mVersion: '1.0',
    url: 'https://github.com/router-for-me/CLIProxyAPI/releases/latest'
  },
  {
    app: 'ollama',
    os: 'linux',
    arch: 'x86',
    version: '0.5.12',
    mVersion: '0.5',
    url: 'https://github.com/ollama/ollama/releases/download/v0.5.12/ollama-linux-amd64.tgz'
  },
  {
    app: 'ollama_models',
    os: 'mac',
    arch: 'x86',
    version: 'qwen2.5-coder:7b',
    mVersion: 'qwen2.5-coder',
    url: 'https://ollama.com/library/qwen2.5-coder'
  },
  {
    app: 'ollama_models',
    os: 'mac',
    arch: 'x86',
    version: 'llama3.2:3b',
    mVersion: 'llama3.2',
    url: 'https://ollama.com/library/llama3.2'
  }
]

const SEED_LANGS: AiLangItem[] = [
  { id: 'lang-id', code: 'id', name: 'Bahasa Indonesia', enabled: true },
  { id: 'lang-en', code: 'en', name: 'English', enabled: true },
  { id: 'lang-zh', code: 'zh', name: '中文', enabled: true },
  { id: 'lang-ja', code: 'ja', name: '日本語', enabled: true }
]

const SEED_PROMPTS: AiPromptItem[] = [
  {
    id: 'prompt-vhost-debug',
    title: 'Debug Web Server & SSL Config',
    category: 'Server',
    prompt:
      'Analyze this Nginx, Caddy, or Apache virtual host configuration and identify port, TLS, or PHP-FPM upstream issues.',
    enabled: true
  },
  {
    id: 'prompt-sql-tune',
    title: 'Optimize Database Query & Config',
    category: 'Database',
    prompt:
      'Review the MySQL/PostgreSQL configuration or slow SQL query and suggest safe index and buffer optimizations.',
    enabled: true
  },
  {
    id: 'prompt-php-fpm',
    title: 'PHP-FPM Pool & Extension Advisor',
    category: 'Runtime',
    prompt:
      'Inspect php.ini and php-fpm pool settings for local development performance and memory limits.',
    enabled: true
  }
]

export function createInitialPortalState(env: PortalEnv = {}): PortalState {
  const apiKeys: ApiKeyRecord[] = []
  if (env.BOOTSTRAP_API_KEY?.trim()) {
    const key = env.BOOTSTRAP_API_KEY.trim()
    apiKeys.push({
      id: 'bootstrap-key',
      name: 'PhoeniXServ Default Key',
      key,
      prefix: `${key.slice(0, 10)}...`,
      scopes: ['*'],
      active: true,
      createdAt: NOW,
      requestCount: 0
    })
  }

  return {
    version: 1,
    settings: {
      requireApiKey: env.REQUIRE_API_KEY !== 'false',
      siteName: 'PhoeniXServ Control Portal',
      publicBaseUrl: env.PUBLIC_BASE_URL?.trim() || 'https://api.phoenixserv.dev'
    },
    apiKeys,
    versions: RAW_VERSIONS.map(makeVersion),
    aiLangs: SEED_LANGS,
    aiPrompts: SEED_PROMPTS,
    licenses: [],
    activationRequests: [],
    telemetry: [],
    feedback: []
  }
}
