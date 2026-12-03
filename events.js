'use strict';

const has = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);

const isDescriptionUpdate = (action) =>
  action?.type === 'updateCard' && has(action.data?.old, 'desc');

const isArchive = (action) =>
  action?.type === 'updateCard' &&
  action.data?.old?.closed === false &&
  action.data?.card?.closed === true;

const isRelevantUpdate = (action) => isDescriptionUpdate(action) || isArchive(action);

const describe = (action) => {
  if (action?.type !== 'updateCard') return action?.type || 'event';
  if (isArchive(action)) return 'updateCard (archive)';
  if (isDescriptionUpdate(action)) return 'updateCard (description)';
  return 'updateCard';
};

module.exports = { isDescriptionUpdate, isArchive, isRelevantUpdate, describe };
