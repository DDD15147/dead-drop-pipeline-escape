# DEAD DROP // Pipeline Escape

낮은 폴리(3ds 감성) + 단색 중심 3D 그래픽으로 만든 1인칭 탈출 FPS입니다. Three.js/WebGL로 3D 월드를 그리고, HUD·아이콘·간판은 SVG로 구성했습니다.

## 플레이 방법

- **목표**: 북쪽 CP-01에서 **돈가방** → 남쪽 CP-02에서 **'Qwen 5 35B a3B with JEPA' CD** → 북쪽 CP-03에서 **기름통**을 확보한 뒤, 남쪽 탈출 게이트에서 2.4초간 버티면 승리합니다.
- **파이프라인**: 맵 한가운데를 가로지르는 거대한 U자형 **SKATE PIPELINE**이 북쪽과 남쪽을 분리합니다. 전력질주 후 슬라이딩 상태로 뛰어들면 스케이트보드처럼 활강해 반대편으로 날아갑니다. 낙하 데미지는 없습니다.
- **적**: 감염자(워커·질주자·거구)와 원거리에서 사격하는 경쟁 약탈자 봇이 체크포인트를 지키고 있습니다. 처치하면 소량의 체력/탄약을 보급합니다.

## 조작법

### 모바일 (가로 화면)
- 왼쪽 가상 스틱: 이동, 끝까지 밀면 전력질주
- 화면 드래그: 시점
- `FIRE`: 사격 / `AIM`: 조준 토글 / `RELOAD`: 재장전
- `JUMP`: 점프, 파이프 활강 중 누르면 공중 런치
- `CROUCH`: 앉기 토글 / `SLIDE`: 슬라이딩(파이프 진입) / `SWAP`: 무기 교체
- 체크포인트 물품은 근처에 가면 자동으로 획득됩니다.

### PC (키보드 + 마우스)
- `WASD`: 이동 / 마우스: 시점 / `LMB`: 사격 / `RMB`: 조준
- `Shift`: 전력질주 / `Ctrl` 또는 `X`: 슬라이딩 / `Space`: 점프
- `C`: 앉기 / `R`: 재장전 / `Q`, `1`, `2`: 무기 교체 / `Esc`: 일시정지

## 로컬 실행

```bash
npm install
npm run dev
```

프로덕션 빌드:

```bash
npm run build
node scripts/serve.mjs
# http://127.0.0.1:4173/
```

## GitHub Pages

`main` 브랜치에 푸시하면 `.github/workflows/deploy-pages.yml` 워크플로가 웹 빌드를 자동으로 배포합니다. 저장소의 **Settings → Pages → Build and deployment**가 **GitHub Actions**로 설정되어 있어야 합니다.

## Android APK

`android/` 폴더는 Capacitor Android 프로젝트입니다. JDK 17과 Android SDK(API 34, Build-Tools 34.0.0)가 필요합니다.

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleRelease
```

생성 파일: `android/app/build/outputs/apk/release/app-release.apk`

## 테스트

```bash
node scripts/qa.mjs all          # 타이틀·활강·체크포인트·탈출·반응형
node scripts/qa-combat.mjs       # 사격·재장전·교체·스틱·점프·일시정지·재도전
node scripts/qa-visual.mjs       # 체크포인트 비주얼 캡처
```
