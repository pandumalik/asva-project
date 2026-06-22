const { getIsTraining } = require('../models');
const { trainAndLoadModels } = require('../utils/ml');

function handleRetrain(req, res) {
    if (getIsTraining()) {
        res.writeHead(409);
        res.end(JSON.stringify({ message: "Model retraining is already in progress." }));
    } else {
        res.writeHead(202);
        res.end(JSON.stringify({ message: "Model retraining process has been initiated." }));
        trainAndLoadModels();
    }
}

module.exports = handleRetrain;