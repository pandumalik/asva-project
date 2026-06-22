// REMOVED jspdf and jspdf-autotable from here
const fs = require("fs");

function drawPieSlice(doc, x, y, radius, startAngle, endAngle, color) {
    doc.setFillColor(color[0], color[1], color[2]);

    const startRad = startAngle * (Math.PI / 180);
    const endRad = endAngle * (Math.PI / 180);

    const steps = 50;
    const angleStep = (endRad - startRad) / steps;

    doc.moveTo(x, y);
    doc.lineTo(x + radius * Math.cos(startRad), y + radius * Math.sin(startRad));

    for (let i = 1; i <= steps; i++) {
        const currentRad = startRad + i * angleStep;
        doc.lineTo(x + radius * Math.cos(currentRad), y + radius * Math.sin(currentRad));
    }

    doc.lineTo(x, y);
    doc.fill();
}

function drawPieChart(doc, x, y, radius, title, data) {
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(40, 40, 40);
    doc.text(title, x - radius, y - radius - 10);

    const total = data.reduce((acc, item) => acc + item.value, 0);
    if (total === 0) {
        doc.setFillColor(200, 200, 200);
        doc.circle(x, y, radius, 'F');
        return;
    }

    let currentAngle = 0;
    data.forEach(item => {
        if (item.value > 0) {
            const sliceAngle = (item.value / total) * 360;
            const startAngle = currentAngle;
            const endAngle = currentAngle + sliceAngle;

            drawPieSlice(doc, x, y, radius, startAngle, endAngle, item.color);

            currentAngle = endAngle;
        }
    });

    doc.setFontSize(11);
    doc.setFont('helvetica', 'normal');
    let legendY = y - radius;

    data.forEach(item => {
        if (item.value > 0) {
            const percent = ((item.value / total) * 100).toFixed(1);
            const legendText = `${item.label}: ${item.value} (${percent}%)`;

            doc.setFillColor(item.color[0], item.color[1], item.color[2]);
            doc.rect(x + radius + 5, legendY - 3.5, 4, 4, 'F');

            doc.setTextColor(0, 0, 0);
            doc.text(legendText, x + radius + 15, legendY);

            legendY += 7;
        }
    });
}

async function generatePDFService(reportData, companyName, repoName) {
    // 1. DYNAMICALLY IMPORT NEW VERSIONS
    const { jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const scanId = reportData.scanId;
    const generationDate = new Date().toLocaleDateString('en-US', {
        year: 'numeric', month: 'long', day: 'numeric'
    });

    const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4'
    });

    doc.setFillColor(248, 249, 250);
    doc.rect(0, 0, 297, 210, 'F');
    doc.setFillColor(33, 100, 170);
    doc.rect(0, 0, 80, 210, 'F');

    try {
        const logoData = fs.readFileSync("logo.png");
        doc.addImage(logoData, 'PNG', 15, 25, 50, 50);
    } catch (err) {
        console.log("logo.png not found, skipping logo.");
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(36);
    doc.setTextColor(40, 40, 40);
    doc.text(companyName, 100, 60);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(26);
    doc.setTextColor(80, 80, 80);
    doc.text('Vulnerability Scan Report', 100, 80);

    doc.setDrawColor(33, 100, 170);
    doc.setLineWidth(1);
    doc.line(100, 85, 280, 85);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(40, 40, 40);
    doc.text(repoName, 100, 105);

    doc.setFontSize(14);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(120, 120, 120);
    doc.text(`Scan ID: ${scanId}`, 100, 130);
    doc.text(`Report Generated: ${generationDate}`, 100, 140);

    doc.addPage('a4', 'landscape');
    doc.setFontSize(24);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(40, 40, 40);
    doc.text('Report Summary', 20, 30);

    const stats = {
        critical: 0, high: 0, medium: 0, low: 0,
        hold: 0, ignore: 0
    };

    reportData.detailedDecisions.forEach(item => {
        const severity = item.vulnerability.severity.toLowerCase();
        const decision = item.decision.toLowerCase();

        if (stats.hasOwnProperty(severity)) stats[severity]++;
        if (stats.hasOwnProperty(decision)) stats[decision]++;
    });

    const totalVulnerabilities = stats.critical + stats.high + stats.medium + stats.low;

    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Overall Recommendation:', 20, 50);
    doc.setFont('helvetica', 'normal');
    doc.text(reportData.overallRecommendation, 85, 50);

    doc.setFont('helvetica', 'bold');
    doc.text('Algorithm Used:', 20, 60);
    doc.setFont('helvetica', 'normal');
    doc.text(reportData.algorithmUsed, 85, 60);

    doc.setFont('helvetica', 'bold');
    doc.text('Total Vulnerabilities Found:', 20, 70);
    doc.setFont('helvetica', 'normal');
    doc.text(totalVulnerabilities.toString(), 85, 70);

    const severityColors = {
        'CRITICAL': [211, 47, 47],
        'HIGH': [245, 124, 0],
        'MEDIUM': [251, 192, 45],
        'LOW': [25, 118, 210]
    };

    const decisionColors = {
        'On Hold': [230, 126, 34],
        'Ignored': [149, 165, 166]
    };

    const vulnerabilityData = [
        { label: 'CRITICAL', value: stats.critical, color: severityColors.CRITICAL },
        { label: 'HIGH', value: stats.high, color: severityColors.HIGH },
        { label: 'MEDIUM', value: stats.medium, color: severityColors.MEDIUM },
        { label: 'LOW', value: stats.low, color: severityColors.LOW },
    ];

    const decisionData = [
        { label: 'On Hold', value: stats.hold, color: decisionColors['On Hold'] },
        { label: 'Ignored', value: stats.ignore, color: decisionColors['Ignored'] },
    ];

    drawPieChart(doc, 50, 140, 30, 'Vulnerability Breakdown', vulnerabilityData);
    drawPieChart(doc, 180, 140, 30, 'Decision Breakdown', decisionData);

    doc.addPage('a4', 'landscape');

    const tableHead = [['Severity', 'Vulnerability Name', 'Scan Type', 'Language', 'Decision']];

    const severityOrder = { 'CRITICAL': 1, 'HIGH': 2, 'MEDIUM': 3, 'LOW': 4 };

    const sortedDecisions = [...reportData.detailedDecisions].sort((a, b) => {
        const sevA = severityOrder[a.vulnerability.severity.toUpperCase()] || 99;
        const sevB = severityOrder[b.vulnerability.severity.toUpperCase()] || 99;
        return sevA - sevB;
    });

    const tableBody = sortedDecisions.map(item => [
        item.vulnerability.severity.toUpperCase(),
        item.vulnerability.vulnerabilityName,
        item.vulnerability.scanType,
        item.vulnerability.language,
        item.decision
    ]);

    autoTable(doc, {
        head: tableHead,
        body: tableBody,
        startY: 30,
        margin: { top: 30, left: 15, right: 15 },
        headStyles: {
            fillColor: [41, 128, 185],
            textColor: [255, 255, 255],
            fontStyle: 'bold'
        },
        alternateRowStyles: {
            fillColor: [245, 245, 245]
        },
        columnStyles: {
            0: { cellWidth: 25 },
            1: { cellWidth: 150 },
            2: { cellWidth: 25 },
            3: { cellWidth: 25 },
            4: { cellWidth: 25 }
        },
        didParseCell: function (data) {
            if (data.column.index === 0 && data.cell.section === 'body') {
                const severity = data.cell.raw;
                if (severityColors[severity]) {
                    data.cell.styles.textColor = severityColors[severity];
                    data.cell.styles.fontStyle = 'bold';
                }
            }
        },
        didDrawPage: function (data) {
            doc.setFontSize(24);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(40, 40, 40);
            doc.text('Detailed Vulnerability List', 15, 20);
        }
    });

    return doc.output('arraybuffer');
}

module.exports = { generatePDFService };