let models = {
    id3: null,
    rf: null
};

let isTraining = false;

const getModels = () => models;
const setModels = (newModels) => { models = newModels; };

const getIsTraining = () => isTraining;
const setIsTraining = (status) => { isTraining = status; };

module.exports = {
    getModels,
    setModels,
    getIsTraining,
    setIsTraining
};