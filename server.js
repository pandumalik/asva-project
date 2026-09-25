const http = require('http');
const cron = require('node-cron');
const { PORT } = require('./config');
const { trainAndLoadModels } = require('./utils/ml');

const handlePredict = require('./routes/predict');
const handleHealth = require('./routes/health');
const handleRetrain = require('./routes/retrain');
const handleVulnerability = require('./routes/vulnerability');
const handleReport = require('./routes/report');
const handleCompare = require('./routes/compare');
const handleBenchmark = require('./routes/benchmark');

const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');

    if (req.url === '/predict' && req.method === 'POST') {
        handlePredict(req, res);
    } else if (req.url === '/health' && req.method === 'GET') {
        handleHealth(req, res);
    } else if (req.url === '/retrain' && req.method === 'GET') {
        handleRetrain(req, res);
    } else if (req.url === '/vulnerability' && req.method === 'POST') {
        handleVulnerability(req, res);
    } else if (req.url === '/report' && req.method === 'POST') {
        handleReport(req, res);
    } else if (req.url === '/compare' && req.method === 'POST') {
        handleCompare(req, res);
    } else if (req.url === '/benchmark' && req.method === 'POST') {
        handleBenchmark(req, res);
    } else {
        res.writeHead(404);
        res.end(JSON.stringify({ error: "Not Found" }));
    }
});

cron.schedule('0 1 * * *', () => {
    console.log("--- KICKING OFF NIGHTLY RETRAINING (CRON) ---");
    trainAndLoadModels();
}, {
    scheduled: true,
    timezone: "Asia/Jakarta"
});

console.log("Starting prediction service...");
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    trainAndLoadModels();
});