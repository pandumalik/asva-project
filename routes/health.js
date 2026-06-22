const { getModels, getIsTraining } = require('../models');

function handleHealth(req, res) {
    const models = getModels();
    res.writeHead(200);
    res.end(JSON.stringify({
        status: 'ok',
        models_loaded: models.id3 !== null && models.rf !== null,
        is_training: getIsTraining()
    }));
}

module.exports = handleHealth;