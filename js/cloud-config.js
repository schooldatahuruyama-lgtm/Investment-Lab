(function (root) {
  'use strict';
  var api = { apiKey: '', databaseURL: '' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { cloudConfig: api });
})(typeof self !== 'undefined' ? self : this);
