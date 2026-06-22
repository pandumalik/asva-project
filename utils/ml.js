const { targetAttribute, features, USE_DATABASE, NUM_TREES_RF } = require('../config');
const { loadDataFromDB, loadDataFromFile } = require('./db');
const { getModels, setModels, getIsTraining, setIsTraining } = require('../models');

function calculateEntropy(dataset) {
    const counts = {};
    const total = dataset.length;
    if (total === 0) return 0;

    dataset.forEach(item => {
        const label = item[targetAttribute];
        counts[label] = (counts[label] || 0) + 1;
    });
    let entropy = 0;
    for (const label in counts) {
        const probability = counts[label] / total;
        entropy -= probability * Math.log2(probability);
    }
    return entropy;
}

function calculateInformationGain(dataset, attribute) {
    const parentEntropy = calculateEntropy(dataset);
    const total = dataset.length;
    const uniqueValues = [...new Set(dataset.map(item => item[attribute]))];

    let weightedEntropy = 0;
    uniqueValues.forEach(value => {
        const subset = dataset.filter(item => item[attribute] === value);
        const subsetEntropy = calculateEntropy(subset);
        weightedEntropy += (subset.length / total) * subsetEntropy;
    });

    return parentEntropy - weightedEntropy;
}

function findBestAttribute(dataset, attributes, isRandomForest = false) {
    let bestAttribute = '';
    let maxGain = -1;

    let attributesToConsider = attributes;
    if (isRandomForest) {
        const numFeaturesToSelect = Math.floor(Math.sqrt(attributes.length)) || 1;
        attributesToConsider = [...attributes].sort(() => 0.5 - Math.random()).slice(0, numFeaturesToSelect);
    }

    attributesToConsider.forEach(attribute => {
        const attrKey = attribute.replace(/"/g, '');
        const gain = calculateInformationGain(dataset, attrKey);
        if (gain > maxGain) {
            maxGain = gain;
            bestAttribute = attribute;
        }
    });

    return bestAttribute;
}

function getMajorityClass(dataset) {
    if (dataset.length === 0) return 'Ignore';
    const counts = {};
    dataset.forEach(item => {
        const label = item[targetAttribute];
        counts[label] = (counts[label] || 0) + 1;
    });
    return Object.keys(counts).reduce((a, b) => counts[a] > counts[b] ? a : b);
}

function buildTree(dataset, attributes, isRandomForest = false) {
    const uniqueLabels = [...new Set(dataset.map(item => item[targetAttribute]))];
    if (uniqueLabels.length === 1) return uniqueLabels[0];

    if (attributes.length === 0) return getMajorityClass(dataset);

    const bestAttribute = findBestAttribute(dataset, attributes, isRandomForest);

    if (!bestAttribute) return getMajorityClass(dataset);
    const tree = { [bestAttribute]: {} };
    const remainingAttributes = attributes.filter(attr => attr !== bestAttribute);

    const attrKey = bestAttribute.replace(/"/g, '');
    const uniqueValues = [...new Set(dataset.map(item => item[attrKey]))];

    uniqueValues.forEach(value => {
        const subset = dataset.filter(item => item[attrKey] === value);
        if (subset.length === 0) {
            tree[bestAttribute][value] = getMajorityClass(dataset);
        } else {
            tree[bestAttribute][value] = buildTree(subset, remainingAttributes, isRandomForest);
        }
    });

    return tree;
}

function buildRandomForest(dataset, attributes, numTrees) {
    const forest = [];
    for (let i = 0; i < numTrees; i++) {
        const sample = [];
        for (let j = 0; j < dataset.length; j++) {
            sample.push(dataset[Math.floor(Math.random() * dataset.length)]);
        }
        forest.push(buildTree(sample, attributes, true));
    }
    return forest;
}

function predict(tree, newItem) {
    if (tree === null) {
        console.log("Cold-Start (predict): Model is null (still initializing).");
        if (newItem.severity === 'HIGH' || newItem.severity === 'CRITICAL') return 'Hold';
        return 'Ignore';
    }
    if (typeof tree === 'string') return tree;
    const attribute = Object.keys(tree)[0];

    if (!attribute) {
        console.log("Cold-Start (predict): Reached empty node for:", newItem);
        if (newItem.severity === 'HIGH' || newItem.severity === 'CRITICAL') {
            return 'Hold';
        } else {
            return 'Ignore';
        }
    }

    const attrKey = attribute.replace(/"/g, '');
    const value = newItem[attrKey];

    if (!tree[attribute] || !tree[attribute][value]) {
        console.log(`Cold-Start (predict): No path for ${attrKey} = ${value}.`);
        if (newItem.severity === 'HIGH' || newItem.severity === 'CRITICAL') {
            return 'Hold';
        } else {
            return 'Ignore';
        }
    }
    return predict(tree[attribute][value], newItem);
}

function predictWithRandomForest(forest, newItem) {
    if (forest === null) {
        console.log("Cold-Start (RF): Model is null (still initializing).");
        if (newItem.severity === 'HIGH' || newItem.severity === 'CRITICAL') return 'Hold';
        return 'Ignore';
    }
    if (forest.length === 0) {
        console.log("Cold-Start (RF): Forest is empty (no training data).");
        if (newItem.severity === 'HIGH' || newItem.severity === 'CRITICAL') {
            return 'Hold';
        } else {
            return 'Ignore';
        }
    }

    const predictions = forest.map(tree => predict(tree, newItem));

    const votes = {};
    predictions.forEach(p => {
        votes[p] = (votes[p] || 0) + 1;
    });

    const validVotes = Object.keys(votes);

    if (validVotes.length === 0) {
        console.log("Cold-Start (RF): No valid votes from forest.");
        if (newItem.severity === 'HIGH' || newItem.severity === 'CRITICAL') {
            return 'Hold';
        } else {
            return 'Ignore';
        }
    }

    return validVotes.reduce((a, b) => votes[a] > votes[b] ? a : b);
}

async function trainAndLoadModels() {
    if (getIsTraining()) {
        console.warn("Retraining request ignored: a training process is already active.");
        return;
    }
    setIsTraining(true);
    console.log("Starting model training process...");
    try {
        const data = USE_DATABASE ? await loadDataFromDB() : loadDataFromFile();
        let newModels = {};

        if (data.length === 0) {
            console.warn("Training data is empty. Models will be empty and rely on fail-safe logic.");
            newModels.id3 = {};
            newModels.rf = [];
        } else {
            console.log("Building ID3 model...");
            newModels.id3 = buildTree(data, features, false);
            console.log("ID3 model built.");
            console.log("Building Random Forest model...");
            newModels.rf = buildRandomForest(data, features, NUM_TREES_RF);
            console.log("Random Forest model built.");
        }

        setModels(newModels);
        console.log("All models are trained and loaded.");
    } catch (error) {
        console.error("CRITICAL: Model training failed:", error.message);
    } finally {
        setIsTraining(false);
    }
}

module.exports = {
    predict,
    predictWithRandomForest,
    trainAndLoadModels
};