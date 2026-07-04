const fs = require('fs');
const path = require('path');

const reportDir = 'D:/personal/code/asva-project/data/report';

function main() {
    const folders = fs.readdirSync(reportDir).filter(f => {
        return fs.statSync(path.join(reportDir, f)).isDirectory();
    });

    console.log("Language/App,ScanType,AlertsGenerated,High,Medium,Low");
    const results = [];

    folders.forEach(folder => {
        const appPath = path.join(reportDir, folder);
        const scans = fs.readdirSync(appPath).filter(s => s.startsWith('scan-'));
        if (scans.length === 0) return;
        
        // Use the latest scan
        scans.sort();
        const latestScan = scans[scans.length - 1];
        const payloadPath = path.join(appPath, latestScan, 'payload.json');
        
        if (fs.existsSync(payloadPath)) {
            const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
            const vulnerabilities = payload.vulnerabilities || [];
            
            let high = 0;
            let medium = 0;
            let low = 0;
            let scanTypeSet = new Set();
            let langSet = new Set();

            vulnerabilities.forEach(v => {
                const sev = (v.severity || '').toUpperCase();
                if (sev === 'CRITICAL' || sev === 'HIGH') high++;
                else if (sev === 'MEDIUM') medium++;
                else low++;

                if (v.scanType) scanTypeSet.add(v.scanType);
                if (v.language) langSet.add(v.language);
            });

            const scanTypes = Array.from(scanTypeSet).join('/');
            const languages = Array.from(langSet).join('/');

            results.push({
                app: folder,
                languages: languages || 'Unknown',
                scanTypes: scanTypes || 'Unknown',
                total: vulnerabilities.length,
                high,
                medium,
                low
            });
        }
    });

    results.forEach(r => {
        console.log(`${r.app},${r.languages},${r.scanTypes},${r.total},${r.high},${r.medium},${r.low}`);
    });
}

main();
