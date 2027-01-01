# Faka 自动发卡平台

轻量、高安全、单文件可部署的开源数字卡密自动发卡平台。采用 **Go + Gin + SQLite (纯 Go 零 CGO)** 与 **React 19 + TypeScript + Tailwind CSS** 构建，支持前端内嵌打包为单一可执行文件。

## 核心特性

- **零依赖单二进制**：使用 `modernc.org/sqlite`（无需 CGO / GCC）+ `go:embed`，单文件运行，Docker 镜像约 25MB。
- **高安全卡密库**：所有卡密与支付私钥/商户密钥均使用 **AES-256-GCM** 加密落库；HMAC-SHA256 去重校验；后台默认脱敏展示，查看明文/作废/清理均记录审计日志。
- **并发防超卖与幂等发卡**：使用 SQLite WAL 模式 + `BEGIN IMMEDIATE` 事务原子锁卡，严格 `int64` 分（fen）金额核验，重复回调严格幂等。
- **防爆破与防爬取**：高熵随机订单号、30 分钟 HMAC 发卡凭证、订单号/邮箱 + 查询密码双因子查单、IP 滑动窗口限流、后台 5 次失败锁定 15 分钟、HttpOnly Cookie + CSRF 双重提交防护。
- **原生支付对接**：内置 **支付宝当面付（RSA2 原生验签）**、**易支付（支付宝/微信/QQ 钱包）** 与仅限测试开关启用的 **模拟支付**。
- **多主题外观**：内置「卡片网格」与「极简列表」2 套布局主题，并支持独立的浅色/深色默认模式配置与后台一键切换。

---

## 默认管理员账号

首次启动会自动初始化纯净空库（仅创建默认管理员账号与基础配置，**不写入任何演示商品或卡密**；如需体验示例商品可设置环境变量 `FAKA_SEED_DEMO=true`）：

- **后台入口**：`/admin`
- **默认用户名**：`admin`
- **默认密码**：`admin123`

> **安全提醒**：首次登录后系统会提示修改默认密码，请在上线前第一时间更换强密码。

---

## 环境变量说明

复制 `.env.example` 为 `.env` 并按需修改：

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `FAKA_ENV` | `development` | 运行环境：`development` 或 `production`。生产模式强制要求配置 `FAKA_CARD_KEY`。 |
| `FAKA_ADDR` | `:8080` | HTTP 监听地址。 |
| `FAKA_DB_PATH` | `./data/faka.db` | SQLite 数据库文件路径。 |
| `FAKA_BASE_URL` | `http://localhost:8080` | 站点公网访问地址（末尾不加 `/`），用于生成支付回调 URL。 |
| `FAKA_CARD_KEY` | *(空)* | **重要**：AES-256-GCM 主密钥，可用 `openssl rand -hex 32` 生成。请务必离线备份，丢失将无法解密已有卡密！ |
| `FAKA_SESSION_SECRET` | *(空)* | 可选，后台会话与发卡 Token 签名密钥；留空时自动基于 `FAKA_CARD_KEY` 派生。 |
| `FAKA_ENABLE_MOCK_PAY` | `false` | 是否启用测试模拟支付，**生产环境严禁设为 `true`**。 |
| `FAKA_SEED_DEMO` | `false` | 首次启动是否写入演示分类/商品/测试卡密；默认 `false`（纯净无数据）。 |
| `FAKA_ORDER_EXPIRE_MINUTES` | `15` | 待支付订单超时关闭分钟数。 |
| `FAKA_COOKIE_SECURE` | `auto` | Cookie `Secure` 标志策略：`auto` / `true` / `false`。 |
| `FAKA_TRUSTED_PROXIES` | *(空)* | 可信反向代理 IP（逗号分隔），用于准确获取客户端真实 IP。 |

---

## 支付渠道配置指南

登录 `/admin` -> **支付渠道** 页面即可可视化配置，所有私钥与密钥均加密保存（留空提交表示保留原密钥）。

### 1. 支付宝当面付 (`alipay_f2f`)
- **AppID**：支付宝开放平台应用 ID。
- **应用私钥**：支持 PKCS#1 / PKCS#8，支持 PEM 格式或纯 Base64 字符串。
- **支付宝公钥**：在开放平台获取的**支付宝公钥**（注意不是应用公钥）。
- **沙箱模式**：测试联调可开启，正式收款请关闭。
- **异步通知地址**：`https://你的域名/api/v1/payments/notify/alipay_f2f`

### 2. 易支付 (`epay`)
- **网关地址**：例如 `https://pay.example.com`（末尾不加 `/`）。
- **商户 ID (PID)** 与 **商户密钥 (Key)**。
- **支付模式**：`redirect`（`submit.php` 跳转收银台）或 `mapi`（`mapi.php` 接口）。
- **启用子通道**：按需勾选 `alipay`、`wxpay`、`qqpay`。
- **异步通知地址**：`https://你的域名/api/v1/payments/notify/epay`
- **同步跳转地址**：`https://你的域名/api/v1/payments/return/epay`

---

## 本地开发与单文件构建

```bash
# 1. 生成本地加密密钥
openssl rand -hex 32

# 2. 启动后端（开启模拟支付便于本地调试）
FAKA_ENABLE_MOCK_PAY=true go run ./cmd/faka

# 3. 启动前端开发服务器（另开终端）
cd web && npm install && npm run dev

# 4. 构建内嵌前端的单二进制文件
make build
# 输出位于 bin/faka
```

---

## GitHub 托管建议

1. 仓库根目录已配置 `.gitignore`，自动忽略 `.env`、`*.db`、`data/`、`bin/`、`web/dist/` 等敏感或构建产物。
2. **切勿**将 `.env` 或包含真实 `FAKA_CARD_KEY` 的配置文件提交到公开仓库。
3. 可在 GitHub Actions 中使用 `make build-linux` 或 `docker build` 自动发布 Release 二进制与 GHCR 镜像。

---

## 部署教程

### 方式一：1Panel Docker 部署（推荐）

#### 1. 首次全新部署

```bash
# 拉取代码到 /www/wwwroot/faka
git clone https://github.com/hurbai/faka.git /www/wwwroot/faka && cd /www/wwwroot/faka

# 创建数据目录并设置容器用户 (UID 10001) 权限
mkdir -p /www/wwwroot/faka/data \
  && chown -R 10001:10001 /www/wwwroot/faka/data \
  && chmod 700 /www/wwwroot/faka/data

# 生成 .env（首次无域名时可将 FAKA_BASE_URL 临时设为 http://公网IP:18080，绑定域名后再改为 https://你的域名）
printf "FAKA_CARD_KEY=%s\nFAKA_BASE_URL=https://shop.yourdomain.com\nFAKA_ENABLE_MOCK_PAY=false\nFAKA_COOKIE_SECURE=auto\n" \
  "$(openssl rand -hex 32)" > /www/wwwroot/faka/.env \
  && chmod 600 /www/wwwroot/faka/.env

# 构建并后台启动
docker compose up -d --build
```

随后在 1Panel **网站 -> 创建网站 -> 反向代理**，将域名反代至 `http://127.0.0.1:18080`，并申请 Let's Encrypt HTTPS 证书（如需自定义宿主机端口，可在 `.env` 中设置 `FAKA_HOST_PORT`）。
> **安全与限流提醒**：
> - 切勿将 `/www/wwwroot/faka` 配置为静态网站根目录，避免公网访问到 `.env` 或 `data/`。
> - 接入 1Panel 反向代理后，建议在 `.env` 中追加 `FAKA_TRUSTED_PROXIES=127.0.0.1,172.16.0.0/12` 并执行 `docker compose up -d`，确保限流与审计日志识别的是真实访客 IP（而非所有访客共用代理 IP 限流）。

#### 2. 日常更新 / 重新部署（保留现有数据）

```bash
cd /www/wwwroot/faka && git pull && docker compose up -d --build
```

> 若仅修改了 `.env` 环境变量（未更新代码），直接重启容器即可生效：
> ```bash
> cd /www/wwwroot/faka && docker compose up -d
> ```

#### 3. 备份与换机恢复（灾难重建）

- **定时备份**：在 1Panel **计划任务 -> 备份目录** 中定期备份 `/www/wwwroot/faka/data`（包含 SQLite 数据库 `faka.db` 与上传图片 `uploads/`）；`/www/wwwroot/faka/.env` 中的 `FAKA_CARD_KEY` 建议单独离线保存在密码管理器中（与云端备份分离）。
- **换机 / 重装后恢复部署**：
  ```bash
  # 1. 拉取代码
  git clone https://github.com/hurbai/faka.git /www/wwwroot/faka && cd /www/wwwroot/faka

  # 2. 将之前备份的 data/ 目录和 .env 文件还原到 /www/wwwroot/faka/ 后，修复权限并启动
  chown -R 10001:10001 /www/wwwroot/faka/data \
    && chmod 700 /www/wwwroot/faka/data \
    && chmod 600 /www/wwwroot/faka/.env \
    && docker compose up -d --build
  ```

### 方式二：宝塔面板（Go 单二进制 + Nginx 反向代理）

1. 在本地或服务器构建 Linux 二进制：
   ```bash
   make build-linux
   ```
2. 将 `bin/faka-linux-amd64` 上传至 `/www/wwwroot/faka/faka` 并赋予执行权限：`chmod +x /www/wwwroot/faka/faka`。
3. 在 `/www/wwwroot/faka/.env` 写入生产环境变量：
   ```env
   FAKA_ENV=production
   FAKA_ADDR=127.0.0.1:8080
   FAKA_DB_PATH=/www/wwwroot/faka/data/faka.db
   FAKA_BASE_URL=https://shop.yourdomain.com
   FAKA_CARD_KEY=填入64位随机密钥
   FAKA_ENABLE_MOCK_PAY=false
   FAKA_TRUSTED_PROXIES=127.0.0.1
   ```
4. 在宝塔面板 **网站 -> Go 项目**（或使用 systemd / Supervisor）托管 `/www/wwwroot/faka/faka`，运行目录设为 `/www/wwwroot/faka`。
5. 在宝塔创建静态/反代站点，配置 SSL 证书，并添加 Nginx 反向代理：
   ```nginx
   location / {
       proxy_pass http://127.0.0.1:8080;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```
6. 定期通过管理后台 **系统设置 -> 下载数据库备份** 导出一致性 SQLite 备份（基于 `VACUUM INTO`），并与 `FAKA_CARD_KEY` 分开异地保存。
