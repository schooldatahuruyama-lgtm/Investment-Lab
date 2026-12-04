(function (root) {
  'use strict';
  var api = { apiKey: 'AIzaSyAdKm_Ln9bmcs12cJ1rziFKLwQMEYYEqic', databaseURL: 'https://investment-lab-9b25f-default-rtdb.firebaseio.com' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.InvestLab = Object.assign(root.InvestLab || {}, { cloudConfig: api });
})(typeof self !== 'undefined' ? self : this);
