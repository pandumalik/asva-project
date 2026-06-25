const fs = require('fs');
const path = require('path');

const HELM_REPO_DIR = path.join(__dirname, '../data/helm-repo');
const DEPENDENCIES_DIR = path.join(__dirname, '../data/dependencies-repo');

if (!fs.existsSync(HELM_REPO_DIR)) {
    console.error(`Error: Helm repo directory not found at: ${HELM_REPO_DIR}`);
    process.exit(1);
}

// 1. Build map of chart name -> { folder, version } under data/dependencies-repo
const chartMap = {};
if (fs.existsSync(DEPENDENCIES_DIR)) {
    const dirs = fs.readdirSync(DEPENDENCIES_DIR).filter(f => fs.statSync(path.join(DEPENDENCIES_DIR, f)).isDirectory());
    dirs.forEach(d => {
        const chartPath = path.join(DEPENDENCIES_DIR, d, 'Chart.yaml');
        if (fs.existsSync(chartPath)) {
            try {
                const content = fs.readFileSync(chartPath, 'utf8');
                const nameMatch = content.match(/^name:\s*['"]?([^\s'"#]+)['"]?/m);
                const versionMatch = content.match(/^version:\s*['"]?([^\s'"#]+)['"]?/m);
                if (nameMatch && versionMatch) {
                    chartMap[nameMatch[1]] = {
                        folder: d,
                        version: versionMatch[1]
                    };
                }
            } catch (e) {
                console.error(`Warning: Failed to read ${chartPath}: ${e.message}`);
            }
        }
    });
}
console.log('Discovered local charts mapping:', chartMap);

// Find all Chart.yaml files under data/helm-repo
function getChartFiles(dir) {
    let results = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
        const fullPath = path.join(dir, file);
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
            results = results.concat(getChartFiles(fullPath));
        } else if (file === 'Chart.yaml') {
            results.push(fullPath);
        }
    });
    return results;
}

const chartFiles = getChartFiles(HELM_REPO_DIR);
console.log(`Found ${chartFiles.length} Chart.yaml files to process.`);

let updatedCount = 0;

chartFiles.forEach(filePath => {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    let changed = false;
    let currentDepName = null;
    
    const updatedLines = lines.map(line => {
        // Match a dependency name (must be indented, i.e., start with whitespace)
        const nameMatch = line.match(/^\s+(?:-\s+)?name:\s*['"]?([^\s'"#]+)['"]?/);
        if (nameMatch) {
            currentDepName = nameMatch[1];
        }
        
        // Match version line if we are inside a dependency
        const versionMatch = line.match(/^(\s*)version:\s*['"]?([^\s'"#]+)['"]?/);
        if (versionMatch && currentDepName) {
            const indent = versionMatch[1];
            if (chartMap[currentDepName]) {
                const targetVersion = `${indent}version: ${chartMap[currentDepName].version}`;
                if (line.trim() !== targetVersion.trim()) {
                    console.log(`  [${path.basename(path.dirname(filePath))}] Updating version constraint for '${currentDepName}':`);
                    console.log(`    Old: ${line.trim()}`);
                    console.log(`    New: ${targetVersion.trim()}`);
                    changed = true;
                    return targetVersion;
                }
            }
        }
        
        // Match a repository line pointing to chartmuseum OR local dependency path
        const repoMatch = line.match(/^(\s*)repository:\s*['"]?(https?:\/\/chartmuseum\.devops[^\s'"]+|file:\/\/(\.\.\/)*dependencies-repo\/[^\s'"]+)['"]?/);
        if (repoMatch) {
            if (currentDepName) {
                const indent = repoMatch[1];
                let targetRepo = "";
                if (chartMap[currentDepName]) {
                    targetRepo = `${indent}repository: "file://../../dependencies-repo/${chartMap[currentDepName].folder}"`;
                } else {
                    targetRepo = `${indent}repository: "http://chartmuseum.devops.bfi.internal"`;
                }
                
                if (line.trim() !== targetRepo.trim()) {
                    console.log(`  [${path.basename(path.dirname(filePath))}] Updating repository for '${currentDepName}':`);
                    console.log(`    Old: ${line.trim()}`);
                    console.log(`    New: ${targetRepo.trim()}`);
                    changed = true;
                    return targetRepo;
                }
            } else {
                console.warn(`  [${path.basename(path.dirname(filePath))}] Warning: Found repository line but no dependency name was identified yet! Skipping replacement for line: ${line.trim()}`);
            }
        }
        
        return line;
    });
    
    if (changed) {
        fs.writeFileSync(filePath, updatedLines.join('\n'), 'utf8');
        updatedCount++;
    }
});

console.log(`\nSuccessfully updated/restored ${updatedCount} Chart.yaml files.`);
