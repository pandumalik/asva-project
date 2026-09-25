/**
 * ASVA Comprehensive SLM Test Suite
 * 
 * Verifies:
 * 1. Diagnostic Tuple & Grounded Prompt Generation (Debug Before You Guess)
 * 2. Closed-Loop Verification Gate V(Delta(v)) across 5 scenarios:
 *    - Valid Code Diff (Pass -> INJECT_PR_PATCH)
 *    - Valid Kubernetes YAML (Pass -> INJECT_PR_PATCH)
 *    - Hallucinated Apology/Refusal (Fail -> ESCALATE_HUMAN_REVIEW)
 *    - Malformed YAML with Tab Indentation (Fail -> ESCALATE_HUMAN_REVIEW)
 *    - Empty Patch (Fail -> ESCALATE_HUMAN_REVIEW)
 * 3. Local SLM HTTP Runner Communication, Streaming & Latency (T_rec)
 * 4. End-to-End Dual-Tier /predict pipeline
 * 5. Multi-Model Comparative /benchmark pipeline (LLaMA vs Qwen vs IBM Granite)
 * 6. Offline Runner Resilience & Fail-Safe Handling
 */

const http = require('http');
const assert = require('assert');
const PromptBuilder = require('../utils/promptBuilder');
const { querySLM, extractPatchDiff, CANDIDATE_MODELS } = require('../utils/slm');
const PatchVerifier = require('../utils/verifier');
const handlePredict = require('../routes/predict');
const handleBenchmark = require('../routes/benchmark');
const { EventEmitter } = require('events');

let passedTests = 0;
let totalTests = 0;

function it(description, fn) {
    totalTests++;
    try {
        const result = fn();
        if (result && typeof result.then === 'function') {
            return result.then(() => {
                console.log(`  [PASS] ${description}`);
                passedTests++;
            }).catch(err => {
                console.error(`  [FAIL] ${description}`);
                console.error(`         ${err.message}`);
            });
        } else {
            console.log(`  [PASS] ${description}`);
            passedTests++;
        }
    } catch (err) {
        console.error(`  [FAIL] ${description}`);
        console.error(`         ${err.message}`);
    }
}

// Mock HTTP Helper for testing route handlers
function callRoute(handler, body) {
    return new Promise((resolve, reject) => {
        const req = new EventEmitter();
        const res = {
            statusCode: 200,
            body: '',
            setHeader() {},
            writeHead(code) { this.statusCode = code; },
            end(data) {
                this.body = data;
                try {
                    resolve({ statusCode: this.statusCode, data: JSON.parse(data) });
                } catch (e) {
                    resolve({ statusCode: this.statusCode, raw: data });
                }
            }
        };

        handler(req, res);

        process.nextTick(() => {
            req.emit('data', Buffer.from(JSON.stringify(body)));
            req.emit('end');
        });
    });
}

// ---------------------------------------------------------------------------
// 1. EMBEDDED TEST SLM SERVER (Simulates Local Ollama on port 11434/11435)
// ---------------------------------------------------------------------------
function startMockSLMServer(port) {
    return new Promise((resolve) => {
        const server = http.createServer((req, res) => {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                const parsed = JSON.parse(body || '{}');
                const model = parsed.model || 'qwen2.5-coder:7b';
                const userMsg = parsed.messages?.find(m => m.role === 'user')?.content || '';

                let generatedPatch = '';

                // Simulate model-specific patch synthesis
                if (userMsg.includes('Kubernetes') || userMsg.includes('securityContext') || userMsg.includes('readOnlyRootFilesystem')) {
                    if (model.includes('granite')) {
                        // IBM Granite specializes in Kubernetes hardening
                        generatedPatch = `\`\`\`diff
--- a/deployment.yaml
+++ b/deployment.yaml
@@ -14,6 +14,8 @@
     spec:
       containers:
       - name: app
+        securityContext:
+          readOnlyRootFilesystem: true
+          allowPrivilegeEscalation: false
\`\`\``;
                    } else {
                        generatedPatch = `\`\`\`diff
--- a/deployment.yaml
+++ b/deployment.yaml
@@ -14,6 +14,7 @@
       containers:
       - name: app
+        securityContext:
+          readOnlyRootFilesystem: true
\`\`\``;
                    }
                } else if (userMsg.includes('SQL Injection') || userMsg.includes('UserDAO')) {
                    generatedPatch = `\`\`\`diff
--- a/src/main/java/dao/UserDAO.java
+++ b/src/main/java/dao/UserDAO.java
@@ -42,3 +42,3 @@
- String query = "SELECT * FROM users WHERE id = " + userId;
+ String query = "SELECT * FROM users WHERE id = ?";
\`\`\``;
                } else {
                    generatedPatch = `\`\`\`diff
--- a/pom.xml
+++ b/pom.xml
@@ -50,3 +50,3 @@
- <version>2.14.0</version>
+ <version>2.17.1</version>
\`\`\``;
                }

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    model: model,
                    created_at: new Date().toISOString(),
                    message: {
                        role: 'assistant',
                        content: generatedPatch
                    },
                    done: true
                }));
            });
        });

        server.listen(port, () => {
            resolve(server);
        });
    });
}

// ---------------------------------------------------------------------------
// TEST RUNNER EXECUTION
// ---------------------------------------------------------------------------
async function runTestSuite() {
    console.log("=========================================================================");
    console.log("             ASVA SLM REMEDIATION & VERIFICATION TEST SUITE               ");
    console.log("=========================================================================\n");

    // -----------------------------------------------------------------------
    // SUITE 1: PromptBuilder ("Debug Before You Guess")
    // -----------------------------------------------------------------------
    console.log(">>> [SUITE 1] Diagnostic Tuple & Grounded Prompt Formulator");

    it("Constructs grounded prompt for SAST application code finding", () => {
        const sastFinding = {
            language: "java",
            scanType: "SAST",
            vulnerabilityName: "SQL Injection in UserDAO",
            severity: "HIGH",
            cweId: "CWE-89",
            filePath: "src/main/java/dao/UserDAO.java",
            lineRange: { start: 42, end: 45 },
            codeSnippet: "String query = \"SELECT * FROM users WHERE id = \" + id;",
            featureVector: [8.0, 0, 0, 14]
        };

        const { systemMessage, userMessage } = PromptBuilder.buildRemediationPrompt(sastFinding);
        assert(systemMessage.includes("Debug Before You Guess"));
        assert(userMessage.includes("Target File: src/main/java/dao/UserDAO.java"));
        assert(userMessage.includes("CWE-89"));
        assert(userMessage.includes("String query = \"SELECT * FROM users WHERE id = \" + id;"));
    });

    it("Constructs grounded prompt for IaC Kubernetes manifest finding (KubeGuard paradigm)", () => {
        const iacFinding = {
            language: "yaml",
            scanType: "IAC",
            vulnerabilityName: "Container root filesystem is not read-only",
            severity: "HIGH",
            cweId: "CKV_K8S_14",
            filePath: "deployments/helm/templates/deployment.yaml",
            lineRange: { start: 14, end: 32 },
            codeSnippet: "image: app:latest\nports:\n- containerPort: 8080",
            iacContext: {
                resource: "Deployment.default.my-app",
                checkType: "kubernetes",
                guideline: "Ensure readOnlyRootFilesystem is set to true under securityContext.",
                evaluatedKeys: ["spec/template/spec/containers/[0]/securityContext/readOnlyRootFilesystem"]
            },
            featureVector: [8.0, 1, 1, 7]
        };

        const { userMessage } = PromptBuilder.buildRemediationPrompt(iacFinding);
        assert(userMessage.includes("CKV_K8S_14"));
        assert(userMessage.includes("Deployment.default.my-app"));
        assert(userMessage.includes("Hardening Guideline: Ensure readOnlyRootFilesystem"));
        assert(userMessage.includes("readOnlyRootFilesystem: true"));
    });

    it("Constructs grounded prompt for SCA Dependency Upgrade finding", () => {
        const scaFinding = {
            language: "java",
            scanType: "SCA",
            vulnerabilityName: "Log4j Remote Code Execution",
            severity: "CRITICAL",
            cveId: "CVE-2021-44228",
            filePath: "pom.xml",
            codeSnippet: "<artifactId>log4j-core</artifactId>\n<version>2.14.1</version>",
            iacContext: {
                package: "org.apache.logging.log4j:log4j-core",
                installedVersion: "2.14.1",
                fixedVersion: "2.17.1"
            },
            featureVector: [10.0, 1, 0, 30]
        };

        const { userMessage } = PromptBuilder.buildRemediationPrompt(scaFinding);
        assert(userMessage.includes("CVE-2021-44228"));
        assert(userMessage.includes("Recommended Safe Version: 2.17.1"));
        assert(userMessage.includes("Dependency Upgrade Requirement"));
    });

    // -----------------------------------------------------------------------
    // SUITE 2: Closed-Loop Verification Gate V(Delta(v))
    // -----------------------------------------------------------------------
    console.log("\n>>> [SUITE 2] Closed-Loop Verification Gate V(Delta(v))");

    const sampleVuln = {
        language: "java",
        scanType: "SAST",
        vulnerabilityName: "SQL Injection in UserDAO",
        severity: "HIGH",
        filePath: "src/main/java/dao/UserDAO.java"
    };

    await it("Accepts valid code unified diff (V=1 -> INJECT_PR_PATCH)", async () => {
        const patch = {
            model: "qwen2.5-coder:7b",
            patchDiff: "--- a/src/main/java/dao/UserDAO.java\n+++ b/src/main/java/dao/UserDAO.java\n@@ -42,3 +42,3 @@\n- String q = \"SELECT * FROM users WHERE id = \" + id;\n+ String q = \"SELECT * FROM users WHERE id = ?\";",
            latencyMs: 340,
            success: true
        };
        const result = await PatchVerifier.verify(patch, sampleVuln);
        assert.strictEqual(result.verified, true);
        assert.strictEqual(result.stage, "ALL_PASSED");
        assert.strictEqual(result.dispatch, "INJECT_PR_PATCH");
    });

    await it("Accepts valid Kubernetes YAML patch (V=1 -> INJECT_PR_PATCH)", async () => {
        const k8sVuln = {
            language: "yaml",
            scanType: "IAC",
            vulnerabilityName: "Container root filesystem is not read-only",
            severity: "HIGH",
            filePath: "deployment.yaml"
        };
        const patch = {
            model: "granite3.3-code:8b",
            patchDiff: "--- a/deployment.yaml\n+++ b/deployment.yaml\n@@ -10,3 +10,6 @@\n       containers:\n       - name: web\n+        securityContext:\n+          readOnlyRootFilesystem: true",
            latencyMs: 290,
            success: true
        };
        const result = await PatchVerifier.verify(patch, k8sVuln);
        assert.strictEqual(result.verified, true);
        assert.strictEqual(result.dispatch, "INJECT_PR_PATCH");
    });

    await it("Rejects hallucinated conversational apology (V=0 -> ESCALATE_HUMAN_REVIEW)", async () => {
        const hallucinated = {
            model: "llama3.1:8b",
            patchDiff: "I apologize, as an AI assistant I cannot write code to modify your repository.",
            latencyMs: 150,
            success: true
        };
        const result = await PatchVerifier.verify(hallucinated, sampleVuln);
        assert.strictEqual(result.verified, false);
        assert.strictEqual(result.stage, "NON_REMEDIATION_OUTPUT");
        assert.strictEqual(result.dispatch, "ESCALATE_HUMAN_REVIEW");
    });

    await it("Rejects Kubernetes YAML patch with illegal tab indentation (V=0 -> ESCALATE_HUMAN_REVIEW)", async () => {
        const k8sVuln = {
            language: "yaml",
            scanType: "IAC",
            vulnerabilityName: "Missing securityContext",
            severity: "HIGH",
            filePath: "deployment.yaml"
        };
        const badYamlPatch = {
            model: "qwen2.5-coder:7b",
            patchDiff: "--- a/deployment.yaml\n+++ b/deployment.yaml\n@@ -10,2 +10,3 @@\n+\tsecurityContext:\n+\t\treadOnlyRootFilesystem: true",
            latencyMs: 210,
            success: true
        };
        const result = await PatchVerifier.verify(badYamlPatch, k8sVuln);
        assert.strictEqual(result.verified, false);
        assert.strictEqual(result.stage, "YAML_SYNTAX_ERROR");
        assert.strictEqual(result.dispatch, "ESCALATE_HUMAN_REVIEW");
    });

    await it("Rejects empty or non-diff output (V=0 -> ESCALATE_HUMAN_REVIEW)", async () => {
        const emptyPatch = {
            model: "llama3.1:8b",
            patchDiff: "",
            latencyMs: 50,
            success: true
        };
        const result = await PatchVerifier.verify(emptyPatch, sampleVuln);
        assert.strictEqual(result.verified, false);
        assert.strictEqual(result.stage, "EMPTY_OUTPUT");
        assert.strictEqual(result.dispatch, "ESCALATE_HUMAN_REVIEW");
    });

    // -----------------------------------------------------------------------
    // SUITE 3: Diff Extraction Utility
    // -----------------------------------------------------------------------
    console.log("\n>>> [SUITE 3] Unified Diff Parser & Extraction Utility");

    it("Extracts clean diff enclosed in markdown fences (```diff ... ```)", () => {
        const raw = "Here is the verified fix:\n```diff\n--- a/file.go\n+++ b/file.go\n@@ -1 +1 @@\n- bad()\n+ good()\n```\nHope this helps!";
        const extracted = extractPatchDiff(raw);
        assert.strictEqual(extracted, "--- a/file.go\n+++ b/file.go\n@@ -1 +1 @@\n- bad()\n+ good()");
    });

    // -----------------------------------------------------------------------
    // SUITE 4 & 5: Live Inference with Local Mock SLM Server
    // -----------------------------------------------------------------------
    console.log("\n>>> [SUITE 4] Live SLM Inference, Latency Tracking & /predict Integration");

    const TEST_PORT = 19434;
    const mockServer = await startMockSLMServer(TEST_PORT);

    // Point SLM config to our test server for suites 4 & 5
    const { slmConfig } = require('../config');
    const originalPort = slmConfig.port;
    slmConfig.port = TEST_PORT;

    try {
        await it("Queries SLM over HTTP and receives structured diff with latency", async () => {
            const prompt = PromptBuilder.buildRemediationPrompt(sampleVuln);
            const slmResult = await querySLM(prompt, "qwen2.5-coder:7b");

            assert.strictEqual(slmResult.success, true);
            assert.strictEqual(slmResult.model, "qwen2.5-coder:7b");
            assert(slmResult.patchDiff.includes("SELECT * FROM users WHERE id = ?"));
            assert(slmResult.latencyMs >= 0);
        });

        await it("End-to-End POST /predict triggers Tier 2 SLM and attaches verified patch", async () => {
            const predictPayload = {
                scanId: "integration-test-001",
                algorithm: "rf",
                repositoryName: "bfi-incentive-api",
                vulnerabilities: [
                    {
                        language: "java",
                        scanType: "SAST",
                        vulnerabilityName: "SQL Injection in UserDAO",
                        severity: "CRITICAL",
                        cweId: "CWE-89",
                        filePath: "src/main/java/dao/UserDAO.java",
                        lineRange: { start: 42, end: 45 },
                        codeSnippet: "String q = \"SELECT * FROM users WHERE id = \" + id;"
                    },
                    {
                        language: "java",
                        scanType: "SAST",
                        vulnerabilityName: "Redundant comment block",
                        severity: "LOW"
                    }
                ]
            };

            const response = await callRoute(handlePredict, predictPayload);
            assert.strictEqual(response.statusCode, 200);
            assert.strictEqual(response.data.overallRecommendation, "Hold");

            const summary = response.data.slmRemediationSummary;
            assert.strictEqual(summary.tier2Triggered, true);
            assert.strictEqual(summary.totalHoldCount, 1);
            assert.strictEqual(summary.verifiedPatchesCount, 1);
            assert.strictEqual(summary.patchCorrectnessRate, 100);

            const heldItem = response.data.detailedDecisions.find(d => d.decision === "Hold");
            assert(heldItem.remediation);
            assert.strictEqual(heldItem.remediation.status, "VERIFIED");
            assert.strictEqual(heldItem.remediation.dispatch, "INJECT_PR_PATCH");
            assert(heldItem.remediation.patchDiff.includes("SELECT * FROM users WHERE id = ?"));
        });

        console.log("\n>>> [SUITE 5] Multi-Model Comparative Evaluation (/benchmark) for RQ3");

        await it("Runs /benchmark comparing LLaMA-3.1, Qwen 2.5 Coder, and IBM Granite", async () => {
            const benchPayload = {
                scanId: "rq3-benchmark-scan",
                repositoryName: "bfi-incentive-api",
                vulnerabilities: [
                    {
                        language: "yaml",
                        scanType: "IAC",
                        vulnerabilityName: "Container root filesystem is not read-only",
                        severity: "HIGH",
                        cweId: "CKV_K8S_14",
                        filePath: "deployment.yaml"
                    }
                ],
                modelsToBenchmark: ["llama3.1:8b", "qwen2.5-coder:7b", "granite3.3-code:8b"]
            };

            const response = await callRoute(handleBenchmark, benchPayload);
            assert.strictEqual(response.statusCode, 200);
            assert.strictEqual(response.data.modelsEvaluated.length, 3);
            assert.strictEqual(response.data.comparativeResults.length, 3);

            for (const res of response.data.comparativeResults) {
                assert(["llama3.1:8b", "qwen2.5-coder:7b", "granite3.3-code:8b"].includes(res.modelName));
                assert.strictEqual(res.totalTested, 1);
                assert.strictEqual(res.patchCorrectnessRate, 100);
                assert(res.avgLatencyMs >= 0);
            }
        });

    } finally {
        // Reset port and close mock server
        slmConfig.port = originalPort;
        mockServer.close();
    }

    // -----------------------------------------------------------------------
    // SUITE 6: Offline Resilience & Fail-Safe Test
    // -----------------------------------------------------------------------
    console.log("\n>>> [SUITE 6] Offline Runner Resilience & Fail-Safe Handling");

    await it("Gracefully handles offline runner without crashing (/predict)", async () => {
        // Points to unopened port to test offline behavior
        slmConfig.port = 54321;

        const payload = {
            scanId: "offline-test-scan",
            algorithm: "rf",
            repositoryName: "bfi-incentive-api",
            vulnerabilities: [
                {
                    language: "java",
                    scanType: "SAST",
                    vulnerabilityName: "SQL Injection in UserDAO",
                    severity: "CRITICAL"
                }
            ]
        };

        const response = await callRoute(handlePredict, payload);
        assert.strictEqual(response.statusCode, 200);
        assert.strictEqual(response.data.overallRecommendation, "Hold");

        const heldItem = response.data.detailedDecisions[0];
        assert.strictEqual(heldItem.remediation.status, "ESCALATE_HUMAN");
        assert.strictEqual(heldItem.remediation.dispatch, "ESCALATE_HUMAN_REVIEW");
        assert.strictEqual(heldItem.remediation.verificationDetails.stage, "RUNNER_OFFLINE");

        // Restore default port
        slmConfig.port = originalPort;
    });

    // -----------------------------------------------------------------------
    // FINAL RESULTS SUMMARY
    // -----------------------------------------------------------------------
    console.log("\n=========================================================================");
    console.log(`TEST SUMMARY: ${passedTests}/${totalTests} tests passed (${Math.round((passedTests / totalTests) * 100)}%)`);
    console.log("=========================================================================");

    if (passedTests === totalTests) {
        process.exit(0);
    } else {
        process.exit(1);
    }
}

runTestSuite().catch(err => {
    console.error("Fatal test error:", err);
    process.exit(1);
});
