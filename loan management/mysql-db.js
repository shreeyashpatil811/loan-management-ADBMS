(function () {
  async function requestJson(url, options = {}) {
    let response;
    try {
      response = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
    } catch (error) {
      if (error instanceof TypeError) {
        const apiUrl = new URL(url, window.location.href);
        const pageLocation = window.location.href;
        const cause = error.message ? ` Browser error: ${error.message}` : '';
        const filePage = window.location.protocol === 'file:'
          ? ` This page is loaded as a local file (${pageLocation}).`
          : ` Current page: ${pageLocation}.`;
        throw new Error(
          `Cannot reach the LoanPro API at ${apiUrl.href}.${filePage} Start server.py and open `
          + `http://127.0.0.1:5000/login.html in the browser.${cause}`,
        );
      }
      throw error;
    }

    if (response.status === 204) return null;

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new Error(
        `The LoanPro API returned invalid JSON for ${url} (HTTP ${response.status}). `
        + `${error.message || 'Check the Flask server response.'}`,
      );
    }
    if (!response.ok) {
      throw new Error(payload.error || 'Request failed.');
    }
    return payload;
  }

  const mysqlDb = {
    async getData() {
      return requestJson('/api/data');
    },
    async insert(table, payload) {
      return requestJson(`/api/${table}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    async update(table, id, payload) {
      return requestJson(`/api/${table}/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    },
    async delete(table, id) {
      await requestJson(`/api/${table}/${id}`, { method: 'DELETE' });
    },
    async addPayment(payload) {
      return requestJson('/api/payments/add', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  };

  window.mysqlDb = mysqlDb;
})();
