name: Build Tauri App (Android & Desktop Ready)

on:
  push:
    branches:
      - main
      - master
  workflow_dispatch:
    inputs:
      build_android:
        description: '构建 Tauri 安卓 Debug APK'
        required: false
        default: true
        type: boolean
      build_desktop:
        description: '构建桌面端安装包（Windows / macOS / Linux）'
        required: false
        default: false
        type: boolean
      android_target:
        description: '安卓架构目标（aarch64 适配主流手机且最快）'
        required: false
        default: 'aarch64'
        type: choice
        options:
          - 'aarch64'
          - 'all'

jobs:
  build-tauri-android:
    if: ${{ github.event_name == 'push' || inputs.build_android != false }}
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Setup Java 17 (Temurin)
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Setup Rust toolchain and Android targets
        uses: dtolnay/rust-toolchain@stable
        with:
          targets: ${{ inputs.android_target == 'all' && 'aarch64-linux-android,armv7-linux-androideabi,x86_64-linux-android' || 'aarch64-linux-android' }}

      - name: Cache Rust build artifacts
        uses: Swatinem/rust-cache@v2
        with:
          workspaces: 'src-tauri -> target'

      - name: Detect and export Android SDK & NDK environment
        shell: bash
        run: |
          SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
          if [ ! -d "$SDK_DIR" ]; then
            echo "未找到 Android SDK 目录: $SDK_DIR"
            exit 1
          fi

          NDK_DIR=""
          if [ -d "$SDK_DIR/ndk" ]; then
            LATEST_NDK="$(ls -1 "$SDK_DIR/ndk" | sort -V | tail -n 1)"
            if [ -n "$LATEST_NDK" ] && [ -d "$SDK_DIR/ndk/$LATEST_NDK" ]; then
              NDK_DIR="$SDK_DIR/ndk/$LATEST_NDK"
            fi
          fi

          if [ -z "$NDK_DIR" ]; then
            SDKMANAGER="$SDK_DIR/cmdline-tools/latest/bin/sdkmanager"
            if [ ! -x "$SDKMANAGER" ]; then
              SDKMANAGER="$(find "$SDK_DIR" -name sdkmanager -type f 2>/dev/null | head -n 1)"
            fi
            if [ -z "$SDKMANAGER" ]; then
              echo "未找到 sdkmanager，无法自动安装 Android NDK"
              exit 1
            fi
            yes | "$SDKMANAGER" "ndk;27.2.12479018"
            NDK_DIR="$SDK_DIR/ndk/27.2.12479018"
          fi

          echo "ANDROID_HOME=$SDK_DIR" >> "$GITHUB_ENV"
          echo "ANDROID_SDK_ROOT=$SDK_DIR" >> "$GITHUB_ENV"
          echo "NDK_HOME=$NDK_DIR" >> "$GITHUB_ENV"
          echo "ANDROID_NDK_HOME=$NDK_DIR" >> "$GITHUB_ENV"
          echo "已就绪 Android SDK=$SDK_DIR, NDK=$NDK_DIR"

      - name: Install dependencies and Tauri CLI
        run: |
          npm install
          npm install --no-save @tauri-apps/cli@^2

      - name: TypeScript typecheck
        run: npm run typecheck

      - name: Generate base app icon and Tauri icon set
        run: |
          node scripts/prepare-tauri.mjs --icons
          npx tauri icon src-tauri/icons/app-icon.png

      - name: Initialize and patch Tauri Android project
        shell: bash
        run: |
          if [ ! -d "src-tauri/gen/android" ]; then
            npx tauri android init --ci
          fi
          npx tauri icon src-tauri/icons/app-icon.png
          node scripts/prepare-tauri.mjs --patch-android

      - name: Build Tauri Android Debug APK
        shell: bash
        run: |
          if [ "${{ inputs.android_target }}" = "all" ]; then
            npx tauri android build --debug --apk
          else
            npx tauri android build --debug --apk --target aarch64
          fi

      - name: Collect Debug APK artifact
        shell: bash
        run: |
          APK_FILE="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*.apk' | head -n 1)"
          if [ -z "$APK_FILE" ] || [ ! -f "$APK_FILE" ]; then
            echo "未在 src-tauri/gen/android/app/build/outputs/apk 找到生成的 .apk 文件"
            exit 1
          fi
          echo "已定位 APK: $APK_FILE"
          cp "$APK_FILE" "工蚁系统-tauri.apk"

      - name: Upload Tauri Android APK
        uses: actions/upload-artifact@v4
        with:
          name: 工蚁系统-tauri
          path: 工蚁系统-tauri.apk
          retention-days: 14

  build-tauri-desktop:
    if: ${{ github.event_name == 'workflow_dispatch' && inputs.build_desktop == true }}
    strategy:
      fail-fast: false
      matrix:
        platform:
          - windows-latest
          - ubuntu-latest
          - macos-latest
    runs-on: ${{ matrix.platform }}

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js 22
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Install Linux system dependencies
        if: matrix.platform == 'ubuntu-latest'
        run: |
          sudo apt-get update
          sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf

      - name: Setup Rust toolchain
        uses: dtolnay/rust-toolchain@stable

      - name: Cache Rust build artifacts
        uses: Swatinem/rust-cache@v2
        with:
          workspaces: 'src-tauri -> target'

      - name: Install dependencies and Tauri CLI
        run: |
          npm install
          npm install --no-save @tauri-apps/cli@^2

      - name: TypeScript typecheck
        run: npm run typecheck

      - name: Generate base app icon and Tauri icon set
        run: |
          node scripts/prepare-tauri.mjs --icons
          npx tauri icon src-tauri/icons/app-icon.png

      - name: Build Tauri Desktop bundle
        run: npx tauri build

      - name: Upload Desktop bundle artifacts
        uses: actions/upload-artifact@v4
        with:
          name: WorkerAntSwarm-desktop-${{ matrix.platform }}
          path: src-tauri/target/release/bundle/**/*
          retention-days: 14