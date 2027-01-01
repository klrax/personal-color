# Overview

<details>
<summary>Relevant source files</summary>

The following files were used as context for generating this wiki page:

- [AGENTS.md](../../AGENTS.md)
- [README.md](../../README.md)
- [backend/README.md](../../backend/README.md)
- [backend/pyproject.toml](../../backend/pyproject.toml)
- [backend/src/personal_color_backend/main.py](../../backend/src/personal_color_backend/main.py)
- [backend/tests/test_health.py](../../backend/tests/test_health.py)
- [mobile/AGENTS.md](../../mobile/AGENTS.md)
- [mobile/app.json](../../mobile/app.json)
- [mobile/eas.json](../../mobile/eas.json)
- [mobile/package.json](../../mobile/package.json)

</details>



The Personal Color application is a cross-platform iOS and Android mobile platform built with Expo and React Native that performs real-time, on-device seasonal color analysis. By leveraging on-device machine learning inference via TensorFlow Lite (`react-native-fast-tflite`) and hardware-accelerated graphics via Skia (`@shopify/react-native-skia`), the application processes facial geometry, lighting corrections, and color extractions locally on the user's device. It is accompanied by a lightweight Python FastAPI backend service (`backend/src/personal_color_backend/main.py`) utilized for supplementary server workflows, health checks, and API validation.

Sources: `README.md:1-15`, `mobile/package.json:1-32`, `backend/src/personal_color_backend/main.py:1-9`

## Monorepo Layout & Architecture

The repository follows a clean monorepo structure containing the mobile client and the Python backend service, adhering to stringent repository engineering standards and code quality guidelines specified in `AGENTS.md`.

* `mobile/`: Houses the complete Expo React Native application. It configures native plugins (`react-native-fast-tflite`, `expo-router`) within `mobile/app.json` and manages dependencies and build scripts within `mobile/package.json`.
* `backend/`: Houses the Python 3.12 FastAPI microservice managed via `uv` (`backend/pyproject.toml`), exposing endpoints such as `/health` (`backend/src/personal_color_backend/main.py`) validated by test suites (`backend/tests/test_health.py`).

```mermaid
graph TD
  Root["Root Repository"] --> Mobile["mobile/ Directory"]
  Root --> Backend["backend/ Directory"]
  Mobile --> MobilePkg["mobile/package.json"]
  Mobile --> MobileConfig["mobile/app.json"]
  Backend --> BackendMain["backend/src/personal_color_backend/main.py"]
  Backend --> BackendConfig["backend/pyproject.toml"]
```
Sources: `AGENTS.md:7-13`, `mobile/package.json:1-32`, `mobile/app.json:1-48`, `backend/src/personal_color_backend/main.py:1-9`, `backend/pyproject.toml:1-14`

The system architecture bridges client-side capture pipelines with server-side API endpoints, ensuring seamless local model execution alongside backend diagnostic support.

```mermaid
graph LR
  ClientApp["Expo Client App"] --> ExpoRouterEntry["expo-router entry (mobile/package.json)"]
  ExpoRouterEntry --> AppJSONConfig["Native App Config (mobile/app.json)"]
  ClientApp --> FastApiSvc["FastAPI Application (backend/src/personal_color_backend/main.py)"]
  FastApiSvc --> HealthCheck["Health Endpoint (backend/tests/test_health.py)"]
```
Sources: `mobile/package.json:1-15`, `mobile/app.json:1-48`, `backend/src/personal_color_backend/main.py:6-9`, `backend/tests/test_health.py:8-12`

Sources: `AGENTS.md:1-13`, `README.md:1-15`

## Child Pages & Detailed Navigation

To explore specific modules of the codebase in depth, refer to the following parent-child sections:

* For setup instructions, development scripts, Expo SDK configurations, EAS build profiles (`mobile/eas.json`), CI workflow integrations, and Python backend setup (`backend/README.md`), see [Getting Started & Development Workflow](./1.1-getting-started-and-development-workflow.md).
* For file-based routing architecture (`mobile/src/app/`), animated splash and intro flows (`mobile/src/intro/`), shared design tokens and UI components (`mobile/src/theme/`), and experimental spike layouts (`mobile/src/spike/`), see [Navigation, Screens & Intro Experience](./1.2-navigation-screens-and-intro-experience.md).

Sources: `mobile/app.json:34-47`, `mobile/eas.json:1-18`, `backend/README.md:1-10`

---

[Wiki Home](./README.md) | [1.1 Getting Started & Development Workflow →](./1.1-getting-started-and-development-workflow.md)
