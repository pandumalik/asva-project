# Open Repositories for Testing Vulnerability Assessment Tools

This document lists **30 open-source repositories** (10 Java, 10 Go, and 10 JavaScript/TypeScript) categorized by their testing utility. They range from **intentionally vulnerable apps** (excellent for validating that your scanners and ML models trigger `Hold` decisions) to **popular production-grade codebases** (excellent for verifying scale, performance, and validating false positives/`Ignore` decisions).

---

## ☕ Java Repositories

Java repositories are ideal for testing **SonarQube SAST**, **Snyk Code**, and **Maven dependency/container scans**.

| # | Repository Name | GitHub URL | Primary Tech Stack | Test Suitability |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **OWASP WebGoat** | [OWASP/WebGoat](https://github.com/OWASP/WebGoat) | Java, Spring Boot | **Intentionally Vulnerable**: Excellent for generating high-density SAST and SCA findings. Will stress-test the `Hold` logic. |
| 2 | **Spring Petclinic** | [spring-projects/spring-petclinic](https://github.com/spring-projects/spring-petclinic) | Java, Spring Boot, Maven | **Standard Reference App**: Good for checking how your tool processes a clean, well-structured modern Spring Boot application. |
| 3 | **Log4Shell Vulnerable App** | [christophetd/log4shell-vulnerable-app](https://github.com/christophetd/log4shell-vulnerable-app) | Java, Spring Boot, Maven | **Targeted Vulnerability**: Contains the critical Log4Shell CVE. Perfect for verifying that your scanner maps critical severity and the ML flags a `Hold` recommendation. |
| 4 | **Halo Blog** | [halo-dev/halo](https://github.com/halo-dev/halo) | Java, Spring Boot, Gradle | **Modern Web App**: Features a large codebase with standard web security aspects (auth, templates, file uploads). |
| 5 | **RuoYi** | [yangzongzhuan/RuoYi](https://github.com/yangzongzhuan/RuoYi) | Java, Spring Boot, MyBatis | **Real-World Backend**: A widely used Chinese admin system containing complex permission configurations and database calls. |
| 6 | **Jenkins Server** | [jenkinsci/jenkins](https://github.com/jenkinsci/jenkins) | Java, Maven | **Large-Scale Enterprise**: Massive codebase to test scan parsing limits and mapper speed. |
| 7 | **Keycloak** | [keycloak/keycloak](https://github.com/keycloak/keycloak) | Java, Quarkus | **Security Core System**: Contains identity management logic. Good for analyzing security libraries. |
| 8 | **Litemall** | [linlinjava/litemall](https://github.com/linlinjava/litemall) | Java, Spring Boot, Vue | **E-commerce App**: Contains payment gateways and shopping cart logic. Great for scanning business logic vulnerabilities. |
| 9 | **OpenSearch** | [opensearch-project/OpenSearch](https://github.com/opensearch-project/OpenSearch) | Java, Gradle | **High Performance**: Large search engine codebase. Good for verifying multi-threaded Gradle build scans. |
| 10 | **Apache Tomcat** | [apache/tomcat](https://github.com/apache/tomcat) | Java, Ant | **Container & App Server**: Classic servlet container. Excellent for building container images and running Snyk Container/Trivy scans. |

---

## 🐹 Go Repositories

Go repositories are ideal for testing **Snyk Code**, **Trivy Go scans**, and verifying **high-speed compilations**.

| # | Repository Name | GitHub URL | Primary Tech Stack | Test Suitability |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Go Vulnerable App** | [tsg-ut/go-vuln-app](https://github.com/tsg-ut/go-vuln-app) | Go, Vanilla HTTP | **Intentionally Vulnerable**: Contains SQL injection, XSS, and command injection vulnerabilities. Ideal for Go SAST testing. |
| 2 | **Hugo** | [gohugoio/hugo](https://github.com/gohugoio/hugo) | Go | **CLI Application**: Standard static site compiler. Useful for testing CLI-based Go tool security. |
| 3 | **Gin Web Framework** | [gin-gonic/gin](https://github.com/gin-gonic/gin) | Go, Gin Framework | **Web Routing**: The most popular Go HTTP router. Great for checking API library vulnerability mappings. |
| 4 | **Fiber Web Framework** | [gofiber/fiber](https://github.com/gofiber/fiber) | Go, Fiber (Fasthttp) | **Fast Router**: Express-like framework in Go. Good for testing custom HTTP handler security checks. |
| 5 | **Helm** | [helm/helm](https://github.com/helm/helm) | Go, Kubernetes client | **K8s Integrations**: Kubernetes package manager codebase. Perfect for verifying parsing of Kubernetes API client packages. |
| 6 | **Gitea** | [go-gitea/gitea](https://github.com/go-gitea/gitea) | Go, SQLite/MySQL | **Full-Stack Go**: Lightweight Git platform. Features complex SQL database interfaces and web templates. |
| 7 | **Grafana** | [grafana/grafana](https://github.com/grafana/grafana) | Go, TypeScript | **Monorepo / Hybrid**: Massive Go backend + TS frontend. Excellent for testing multi-language setups. |
| 8 | **Prometheus** | [prometheus/prometheus](https://github.com/prometheus/prometheus) | Go | **Systems Utility**: Standard monitoring codebase. Good for testing network utility vulnerability filters. |
| 9 | **CockroachDB** | [cockroachdb/cockroach](https://github.com/cockroachdb/cockroach) | Go, C++ | **Enterprise Database**: Massive database engine code. Good for high-intensity scan stress testing. |
| 10 | **Moby / Docker** | [moby/moby](https://github.com/moby/moby) | Go | **Infrastructure Daemon**: The core engine of Docker. Excellent for container daemon security testing. |

---

## ⚡ JavaScript / TypeScript Repositories

JavaScript/TypeScript repositories are ideal for testing **npm/yarn dependency vulnerabilities (SCA)**, **Snyk Code SAST**, and **Express/Next.js frameworks**.

| # | Repository Name | GitHub URL | Primary Tech Stack | Test Suitability |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **OWASP Juice Shop** | [juice-shop/juice-shop](https://github.com/juice-shop/juice-shop) | TypeScript, Node, Angular | **Intentionally Vulnerable**: The gold standard of vulnerable modern JS web applications. Generates vast amounts of SAST and dependency findings. |
| 2 | **OWASP NodeGoat** | [OWASP/NodeGoat](https://github.com/OWASP/NodeGoat) | JavaScript, Express, MongoDB | **Intentionally Vulnerable**: Classic Express/Mongo vulnerable application. Excellent for database and server injection scans. |
| 3 | **Strapi CMS** | [strapi/strapi](https://github.com/strapi/strapi) | JavaScript, React, Koa | **Headless CMS**: Large real-world CMS. Good for testing API authentication and authorization vulnerabilities. |
| 4 | **Express** | [expressjs/express](https://github.com/expressjs/express) | JavaScript | **Core Library**: The standard web framework library. Great for testing library dependency graphs. |
| 5 | **NestJS** | [nestjs/nest](https://github.com/nestjs/nest) | TypeScript | **Enterprise TS Framework**: Modular TypeScript server architecture. Good for dependency injection testing. |
| 6 | **Ghost** | [TryGhost/Ghost](https://github.com/TryGhost/Ghost) | JavaScript, Node.js | **Production Web App**: Professional publishing tool. Large production application with file handlers and database models. |
| 7 | **Payload CMS** | [payloadcms/payload](https://github.com/payloadcms/payload) | TypeScript, Next.js, React | **Modern Monorepo**: Heavy Next.js stack with administrative panels. Good for modern SPA/SSR security testing. |
| 8 | **AdonisJS** | [adonisjs/core](https://github.com/adonisjs/core) | TypeScript | **Full-Stack Framework**: Node MVC framework. Excellent for scanning MVC structures (controllers, models). |
| 9 | **Excalidraw** | [excalidraw/excalidraw](https://github.com/excalidraw/excalidraw) | TypeScript, React | **Frontend App**: Collaborative drawing application. Excellent for testing frontend client-side security (XSS, local storage). |
| 10 | **Cal.com** | [calcom/cal.com](https://github.com/calcom/cal.com) | TypeScript, Next.js, Prisma | **Large Next.js Project**: Production application with high-density scheduling APIs. Great for complex routing scans. |

---

## 🛠️ Recommended Testing Strategy

To validate that your pipeline and machine learning models perform correctly across these environments, follow this testing matrix:

```mermaid
matrix
    "Scan Type" --> "Target Repositories" --> "Pipeline Goal"
    "SAST (SonarQube/Snyk)" --> "OWASP WebGoat & OWASP Juice Shop" --> "Generate high-severity findings; verify that models recommend 'Hold'"
    "SCA Dependencies" --> "Log4Shell App & OWASP NodeGoat" --> "Find vulnerable libraries; verify correct mapping of CVEs"
    "IaC (Trivy/Checkov)" --> "spring-projects/spring-petclinic (if it has charts)" --> "Check infrastructure misconfigurations (Trivy/Checkov)"
    "Normal Performance" --> "Hugo & Gin" --> "Ensure zero-downtime, fast predictions, and clean PDF generation"
```
