/**
 * PromptBuilder: "Debug Before You Guess" Diagnostic Tuple Formulator
 * 
 * Compiles a structured, grounded diagnostic tuple:
 * D(v_j) = <CWE_ID, FilePath, LineRange, x_v_j, S_ast, K_ctx>
 * 
 * Provides specialized conditioning prompts for SLMs to eliminate
 * ungrounded hallucination and enforce strictly valid patch diff synthesis.
 */

class PromptBuilder {
    /**
     * Builds a structured prompt for a given vulnerability diagnostic tuple.
     * @param {Object} vuln - Normalized vulnerability object
     * @param {string} [targetFramework='code'] - 'code' | 'kubernetes' | 'dependency'
     * @returns {{ systemMessage: string, userMessage: string }}
     */
    static buildRemediationPrompt(vuln, targetFramework = null) {
        const {
            cweId,
            cveId,
            vulnerabilityName,
            severity,
            language,
            scanType,
            filePath,
            lineRange,
            codeSnippet,
            iacContext,
            featureVector
        } = vuln;

        const isIaC = scanType === 'IAC' || (filePath && (filePath.endsWith('.yaml') || filePath.endsWith('.yml')));
        const isSCA = scanType === 'SCA' || cveId;

        // 1. Specialized System Prompt
        let systemMessage = `You are ASVA's automated Tier 2 Security Remediation Engine.
Your task is to synthesize a precise, minimal, production-grade security remediation patch.
Under the "Debug Before You Guess" paradigm, you MUST base your patch strictly on the verified diagnostic facts provided below.
DO NOT hallucinate changes to unrelated logic.
Respond ONLY with a standard Git unified diff block (enclosed in \`\`\`diff) or clean configuration replacement.
Do NOT include conversational preamble or pleasantries.`;

        // 2. Format Context Blocks
        let contextDetails = `=== DIAGNOSTIC CONTEXT ===\n`;
        contextDetails += `Target File: ${filePath || 'Unknown File'}\n`;
        if (lineRange && lineRange.start) {
            contextDetails += `Line Range: ${lineRange.start}${lineRange.end ? ` to ${lineRange.end}` : ''}\n`;
        }
        contextDetails += `Language / Ecosystem: ${language || 'General'}\n`;
        contextDetails += `Severity: ${severity} (CVSS: ${featureVector?.[0] || 'N/A'})\n`;
        if (cweId) contextDetails += `CWE / Rule ID: ${cweId}\n`;
        if (cveId) contextDetails += `CVE ID: ${cveId}\n`;

        // Append concrete source / AST snippet if available
        if (codeSnippet) {
            contextDetails += `\n=== SOURCE CODE / AST SLICE ===\n\`\`\`\n${codeSnippet}\n\`\`\`\n`;
        }

        // Append Kubernetes Security Context (KubeGuard paradigm)
        if (isIaC && iacContext) {
            contextDetails += `\n=== KUBERNETES / CLOUD-NATIVE CONTEXT ===\n`;
            if (iacContext.resource) contextDetails += `Resource: ${iacContext.resource}\n`;
            if (iacContext.checkType) contextDetails += `Check Type: ${iacContext.checkType}\n`;
            if (iacContext.guideline) contextDetails += `Hardening Guideline: ${iacContext.guideline}\n`;
            if (iacContext.evaluatedKeys && iacContext.evaluatedKeys.length > 0) {
                contextDetails += `Misconfigured Manifest Keys: ${JSON.stringify(iacContext.evaluatedKeys)}\n`;
            }
        }

        // Append SCA / Dependency Upgrade context
        if (isSCA && iacContext) {
            contextDetails += `\n=== DEPENDENCY UPGRADE CONTEXT ===\n`;
            if (iacContext.package) contextDetails += `Vulnerable Package: ${iacContext.package}@${iacContext.installedVersion || 'N/A'}\n`;
            if (iacContext.fixedIn || iacContext.fixedVersion) {
                contextDetails += `Recommended Safe Version: ${iacContext.fixedIn || iacContext.fixedVersion}\n`;
            }
        }

        // 3. User Instruction formulation
        let taskInstruction = `=== REMEDIATION TASK ===\n`;
        if (isIaC) {
            taskInstruction += `Hardening Requirement:
Remediate "${vulnerabilityName}" in the Kubernetes/IaC manifest adhering to the principle of least privilege:
- Set securityContext (e.g., readOnlyRootFilesystem: true, allowPrivilegeEscalation: false, drop ALL capabilities, runAsNonRoot: true) where applicable.
- Output ONLY the unified diff (- lines to remove, + lines to add) for ${filePath || 'manifest.yaml'}.`;
        } else if (isSCA) {
            taskInstruction += `Dependency Upgrade Requirement:
Update package manifest (${filePath || 'package configuration'}) to resolve "${vulnerabilityName}".
Output ONLY the unified diff updating the dependency version.`;
        } else {
            taskInstruction += `Code Repair Requirement:
Synthesize a security patch fixing "${vulnerabilityName}".
- Mitigate ${cweId || 'the vulnerability'} without altering surrounding business logic.
- Output ONLY the unified diff (- lines to remove, + lines to add).`;
        }

        const userMessage = `${contextDetails}\n${taskInstruction}`;

        return {
            systemMessage,
            userMessage
        };
    }
}

module.exports = PromptBuilder;
