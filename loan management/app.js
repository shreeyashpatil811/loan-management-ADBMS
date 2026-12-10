(function () {
  const sessionKey = 'loanpro_session';
  const defaultState = {
    customers: [],
    loan_types: [],
    loans: [],
    payments: [],
    documents: [],
    capabilities: {},
    schema: [],
  };

  const state = { ...defaultState };

  function showToast(message, type = 'success') {
    const host = document.getElementById('toastHost');
    if (!host) return;

    const toast = document.createElement('div');
    toast.className = `toast-item ${type}`;
    toast.textContent = message;
    host.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 250);
    }, 2600);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    }[char]));
  }

  function loadSession() {
    const saved = localStorage.getItem(sessionKey);
    if (!saved) {
      window.location.href = 'login.html';
      return null;
    }
    try {
      return JSON.parse(saved);
    } catch (error) {
      localStorage.removeItem(sessionKey);
      window.location.href = 'login.html';
      return null;
    }
  }

  function setUserPill(user) {
    const nameEl = document.getElementById('userName');
    const avEl = document.getElementById('userAv');
    if (nameEl && user) {
      nameEl.textContent = user.name || user.email || 'Admin';
    }
    if (avEl && user) {
      const initials = (user.name || user.email || 'A').trim().charAt(0).toUpperCase();
      avEl.textContent = initials;
    }
  }

  function getCustomerName(customerId) {
    const customer = state.customers.find((item) => Number(item.id) === Number(customerId));
    return customer ? customer.customer_name : 'Unknown';
  }

  function getLoanTypeName(typeId) {
    const type = state.loan_types.find((item) => Number(item.id) === Number(typeId));
    return type ? type.type_name : 'Unknown';
  }

  function paymentLoanId(payment) {
    const loanCode = /^L0*(\d+)$/i.exec(String(payment.loan_id || ''));
    if (loanCode) return Number(loanCode[1]);
    const numericId = Number(payment.loan_id);
    return Number.isFinite(numericId) && numericId > 0 ? numericId : null;
  }

  function paymentsForLoan(loan) {
    return state.payments.filter((payment) => paymentLoanId(payment) === Number(loan.id));
  }

  function paymentCustomerId(payment) {
    return payment.customer_id
      ?? state.loans.find((loan) => Number(loan.id) === paymentLoanId(payment))?.customer_id;
  }

  function isCollectedPayment(payment) {
    return payment.payment_status === 'Paid' || payment.payment_status === 'Completed';
  }

  function formatCurrency(value) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  function renderSelect(id, options, placeholder) {
    const select = document.getElementById(id);
    if (!select) return;

    const currentValue = select.value || '';
    select.innerHTML = `<option value="">${placeholder}</option>` + options.map((option) => {
      const value = option.id ?? option.value ?? '';
      const label = option.label ?? option.name ?? option.customer_name ?? option.type_name ?? option.text ?? option.value ?? '';
      return `<option value="${value}" ${String(currentValue) === String(value) ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    }).join('');
  }

  function renderDashboard() {
    const totalCustomers = state.customers.length;
    const totalLoans = state.loans.length;
    const pendingLoans = state.loans.filter((loan) => loan.status === 'Pending').length;
    const totalPayments = state.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const totalDisbursed = state.loans.reduce((sum, loan) => sum + Number(loan.loan_amount || 0), 0);
    const totalCollected = state.payments
      .filter(isCollectedPayment)
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

    document.getElementById('st-customers').textContent = String(totalCustomers);
    document.getElementById('st-loans').textContent = String(totalLoans);
    document.getElementById('st-pending').textContent = String(pendingLoans);
    document.getElementById('st-payments').textContent = String(state.payments.length);
    document.getElementById('st-disbursed').textContent = formatCurrency(totalDisbursed);
    document.getElementById('st-collected').textContent = formatCurrency(totalCollected);

    const recentLoans = [...state.loans].slice(-5).reverse();
    const recentMarkup = recentLoans.length
      ? recentLoans.map((loan) => {
          const statusClass = {
            Pending: 'b-pending',
            Approved: 'b-approved',
            Rejected: 'b-rejected',
            Paid: 'b-paid',
          }[loan.status] || 'b-pending';
          return `
          <tr>
            <td>#${loan.id}</td>
            <td>${escapeHtml(getCustomerName(loan.customer_id))}</td>
            <td>${escapeHtml(getLoanTypeName(loan.loan_type_id))}</td>
            <td>${formatCurrency(loan.loan_amount)}</td>
            <td><span class="badge ${statusClass}">${escapeHtml(loan.status)}</span></td>
            <td>${loan.application_date || '--'}</td>
          </tr>
        `;
        }).join('')
      : '<tr><td colspan="6" class="no-data">No loans yet.</td></tr>';
    document.getElementById('dash-recent-loans').innerHTML = recentMarkup;

    const statusCounts = ['Pending', 'Approved', 'Rejected', 'Paid'];
    const statusMarkup = statusCounts.map((status) => {
      const count = state.loans.filter((loan) => loan.status === status).length;
      const pct = totalLoans ? (count / totalLoans) * 100 : 0;
      return `
        <div class="sb-row">
          <div class="sb-label"><span>${status}</span><strong>${count}</strong></div>
          <div class="sb-bar"><span style="width:${pct}%"></span></div>
        </div>
      `;
    }).join('');
    document.getElementById('statusBreakdown').innerHTML = statusMarkup;

    const badgeCount = document.getElementById('notifCount');
    if (badgeCount) badgeCount.textContent = String(state.payments.length || 0);
  }

  function renderCustomers() {
    const body = document.getElementById('custBody');
    if (!body) return;

    if (!state.customers.length) {
      body.innerHTML = '<tr><td colspan="7" class="no-data">No customers found.</td></tr>';
      return;
    }

    body.innerHTML = state.customers.map((customer) => `
      <tr>
        <td>${customer.id}</td>
        <td>${escapeHtml(customer.customer_name)}</td>
        <td>${escapeHtml(customer.phone || '--')}</td>
        <td>${escapeHtml(customer.email)}</td>
        <td>${escapeHtml(customer.address || '--')}</td>
        <td>${state.loans.filter((loan) => Number(loan.customer_id) === Number(customer.id)).length}</td>
        <td>
          <button class="mini-btn danger" data-remove-customer="${customer.id}">Delete</button>
        </td>
      </tr>
    `).join('');
  }

  function renderLoanTypes() {
    const body = document.getElementById('ltBody');
    if (!body) return;

    if (!state.loan_types.length) {
      body.innerHTML = '<tr><td colspan="5" class="no-data">No loan types.</td></tr>';
      return;
    }

    body.innerHTML = state.loan_types.map((type) => `
      <tr>
        <td>${type.id}</td>
        <td>${escapeHtml(type.type_name)}</td>
        <td>${Number(type.interest_rate).toFixed(1)}%</td>
        <td>${formatCurrency(type.max_amount)}</td>
        <td><button class="mini-btn danger" data-remove-loan-type="${type.id}">Delete</button></td>
      </tr>
    `).join('');
  }

  function renderLoans() {
    const body = document.getElementById('loanBody');
    const footer = document.getElementById('loanFooter');
    if (!body) return;

    const search = (document.getElementById('loan-search') || {}).value || '';
    const filter = (document.getElementById('loan-filter-status') || {}).value || 'all';
    const rows = state.loans.filter((loan) => {
      const matchesStatus = filter === 'all' || loan.status === filter;
      const label = `${getCustomerName(loan.customer_id)} ${getLoanTypeName(loan.loan_type_id)}`.toLowerCase();
      const matchesSearch = !search || label.includes(search.toLowerCase());
      return matchesStatus && matchesSearch;
    });

    body.innerHTML = rows.length
      ? rows.map((loan) => {
          const statusClass = {
            Pending: 'b-pending',
            Approved: 'b-approved',
            Rejected: 'b-rejected',
            Paid: 'b-paid',
          }[loan.status] || 'b-pending';
          return `
          <tr>
            <td>#${loan.id}</td>
            <td>${escapeHtml(getCustomerName(loan.customer_id))}</td>
            <td>${escapeHtml(getLoanTypeName(loan.loan_type_id))}</td>
            <td>${formatCurrency(loan.loan_amount)}</td>
            <td>${loan.loan_term ?? '--'}</td>
            <td>${loan.application_date || '--'}</td>
            <td><span class="badge ${statusClass}">${escapeHtml(loan.status)}</span></td>
            <td><button class="mini-btn danger" data-remove-loan="${loan.id}">Delete</button></td>
          </tr>
        `;
        }).join('')
      : '<tr><td colspan="8" class="no-data">No loans found.</td></tr>';

    if (footer) {
      footer.innerHTML = `Showing ${rows.length} of ${state.loans.length} loan records.`;
    }
  }

  function renderPayments() {
    const body = document.getElementById('payBody');
    if (!body) return;

    if (!state.payments.length) {
      body.innerHTML = '<tr><td colspan="6" class="no-data">No payments yet.</td></tr>';
      return;
    }

    body.innerHTML = state.payments.map((payment) => `
      <tr>
        <td>#${payment.id}</td>
        <td>${escapeHtml(payment.loan_id || '--')}</td>
        <td>${escapeHtml(getCustomerName(paymentCustomerId(payment)))}</td>
        <td>${formatCurrency(payment.amount)}</td>
        <td>${payment.payment_date || '--'}</td>
        <td>${escapeHtml(payment.payment_status || '--')}</td>
      </tr>
    `).join('');
  }

  function renderDocuments() {
    const body = document.getElementById('docBody');
    if (!body) return;

    const filter = document.getElementById('doc-filter')?.value || 'all';
    const rows = state.documents.filter((doc) => (
      filter === 'all' || (doc.verification_status || 'Not tracked') === filter
    ));

    body.innerHTML = rows.length
      ? rows.map((doc) => `
          <tr>
            <td>#${doc.id}</td>
            <td>${doc.loan_id ? `#${escapeHtml(doc.loan_id)}` : '--'}</td>
            <td>${escapeHtml(getCustomerName(
              doc.customer_id
              ?? state.loans.find((loan) => Number(loan.id) === Number(doc.loan_id))?.customer_id,
            ))}</td>
            <td>${escapeHtml(doc.document_type)}</td>
            <td>${doc.submitted_date || '--'}</td>
            <td>${escapeHtml(doc.verification_status || 'Not tracked')}</td>
            <td><button class="mini-btn danger" data-remove-document="${doc.id}">Delete</button></td>
          </tr>
        `).join('')
      : '<tr><td colspan="7" class="no-data">No documents.</td></tr>';
  }

  function renderReports() {
    const summaryBody = document.getElementById('viewSummaryBody');
    if (summaryBody) {
      summaryBody.innerHTML = state.loans.length
        ? state.loans.map((loan) => `
            <tr>
              <td>#${loan.id}</td>
              <td>${escapeHtml(getCustomerName(loan.customer_id))}</td>
              <td>${escapeHtml(getLoanTypeName(loan.loan_type_id))}</td>
              <td>${state.loan_types.find((type) => Number(type.id) === Number(loan.loan_type_id))?.interest_rate ?? 0}%</td>
              <td>${formatCurrency(loan.loan_amount)}</td>
              <td>${formatCurrency(paymentsForLoan(loan).filter(isCollectedPayment).reduce((sum, p) => sum + Number(p.amount || 0), 0))}</td>
              <td>${formatCurrency(Number(loan.loan_amount || 0) - paymentsForLoan(loan).filter(isCollectedPayment).reduce((sum, p) => sum + Number(p.amount || 0), 0))}</td>
              <td>${escapeHtml(loan.status)}</td>
            </tr>
          `).join('')
        : '<tr><td colspan="8" class="no-data">No loans to display.</td></tr>';
    }

    const topCustBody = document.getElementById('topCustBody');
    if (topCustBody) {
      const grouped = state.customers.map((customer) => {
        const loans = state.loans.filter((loan) => Number(loan.customer_id) === Number(customer.id));
        const totalBorrowed = loans.reduce((sum, loan) => sum + Number(loan.loan_amount || 0), 0);
        const totalPaid = state.payments
          .filter((payment) => Number(paymentCustomerId(payment)) === Number(customer.id) && isCollectedPayment(payment))
          .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
        return { customer_name: customer.customer_name, loanCount: loans.length, totalBorrowed, totalPaid };
      }).sort((a, b) => b.loanCount - a.loanCount).slice(0, 5);

      topCustBody.innerHTML = grouped.length ? grouped.map((row) => `
        <tr><td>${escapeHtml(row.customer_name)}</td><td>${row.loanCount}</td><td>${formatCurrency(row.totalBorrowed)}</td><td>${formatCurrency(row.totalPaid)}</td></tr>
      `).join('') : '<tr><td colspan="4" class="no-data">No data.</td></tr>';
    }

    const loanByTypeBody = document.getElementById('loanByTypeBody');
    if (loanByTypeBody) {
      const rows = state.loan_types.map((type) => {
        const loans = state.loans.filter((loan) => Number(loan.loan_type_id) === Number(type.id));
        const total = loans.reduce((sum, loan) => sum + Number(loan.loan_amount || 0), 0);
        return { type_name: type.type_name, count: loans.length, total, avg: loans.length ? total / loans.length : 0 };
      });

      loanByTypeBody.innerHTML = rows.length ? rows.map((row) => `
        <tr><td>${escapeHtml(row.type_name)}</td><td>${row.count}</td><td>${formatCurrency(row.total)}</td><td>${formatCurrency(row.avg)}</td></tr>
      `).join('') : '<tr><td colspan="4" class="no-data">No loan types.</td></tr>';
    }

    const nullReport = document.getElementById('nullReport');
    if (nullReport) {
      const missingPhone = state.customers.filter((customer) => !customer.phone).length;
      const missingAddress = state.customers.filter((customer) => !customer.address).length;
      nullReport.innerHTML = `
        <div class="sb-row"><div class="sb-label"><span>Customers without phone</span><strong>${missingPhone}</strong></div></div>
        <div class="sb-row"><div class="sb-label"><span>Customers without address</span><strong>${missingAddress}</strong></div></div>
      `;
    }
  }

  function renderSubqueries() {
    const custBody = document.getElementById('subCustBody');
    if (custBody) {
      const rows = state.customers.map((customer) => ({
        id: customer.id,
        name: customer.customer_name,
        email: customer.email,
        count: state.loans.filter((loan) => Number(loan.customer_id) === Number(customer.id)).length,
      })).filter((customer) => customer.count > 0).slice(0, 5);
      custBody.innerHTML = rows.length ? rows.map((row) => `
        <tr><td>${row.id}</td><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.email)}</td><td>${row.count}</td></tr>
      `).join('') : '<tr><td colspan="4" class="no-data">No results.</td></tr>';
    }

    const loanBody = document.getElementById('subLoanBody');
    if (loanBody) {
      const avg = state.loans.length ? state.loans.reduce((sum, loan) => sum + Number(loan.loan_amount || 0), 0) / state.loans.length : 0;
      const rows = state.loans.filter((loan) => Number(loan.loan_amount || 0) > avg);
      loanBody.innerHTML = rows.length ? rows.map((loan) => `
        <tr><td>#${loan.id}</td><td>${escapeHtml(getCustomerName(loan.customer_id))}</td><td>${escapeHtml(getLoanTypeName(loan.loan_type_id))}</td><td>${formatCurrency(loan.loan_amount)}</td><td>${escapeHtml(loan.status)}</td></tr>
      `).join('') : '<tr><td colspan="5" class="no-data">No results.</td></tr>';
    }

    const fnSelect = document.getElementById('fn-custId');
    if (fnSelect) {
      renderSelect('fn-custId', state.customers.map((customer) => ({ id: customer.id, label: `${customer.customer_name} (${customer.email})` })), 'Select customer');
    }
  }

  function renderSchema() {
    const grid = document.getElementById('schemaGrid');
    if (!grid) return;

    grid.innerHTML = state.schema.map((table) => `
      <div class="schema-card">
        <div class="schema-card-head"><i class="fa-solid fa-table"></i> ${escapeHtml(table.name)}</div>
        <div class="schema-card-body">
          ${table.columns.map((column) => `<span>${escapeHtml(column)}</span>`).join('')}
        </div>
      </div>
    `).join('');
  }

  function applyDatabaseCapabilities() {
    const capabilities = state.capabilities || {};
    const setFieldVisible = (fieldId, visible, required = false) => {
      const field = document.getElementById(fieldId);
      if (!field) return;
      const group = field.closest('.field-group');
      if (group) group.hidden = !visible;
      field.required = visible && required;
      field.disabled = !visible;
    };

    setFieldVisible(
      'c-dob',
      Boolean(capabilities.customer_date_of_birth),
      Boolean(capabilities.customer_date_of_birth_required),
    );
    setFieldVisible('c-phone', true, Boolean(capabilities.customer_phone_required));
    const dobRequired = document.getElementById('c-dob-required');
    const phoneRequired = document.getElementById('c-phone-required');
    if (dobRequired) dobRequired.hidden = !capabilities.customer_date_of_birth_required;
    if (phoneRequired) phoneRequired.hidden = !capabilities.customer_phone_required;

    const term = document.getElementById('l-term');
    if (term) {
      term.disabled = !capabilities.loan_term;
      term.required = Boolean(capabilities.loan_term);
      term.placeholder = capabilities.loan_term ? 'e.g. 24' : 'Not stored in this database';
    }

    setFieldVisible('p-method', Boolean(capabilities.payment_method), Boolean(capabilities.payment_method));
    const paymentStatus = document.getElementById('p-status');
    if (paymentStatus) {
      const statuses = capabilities.payment_statuses || ['Completed', 'Pending', 'Failed'];
      paymentStatus.innerHTML = statuses.map((status) => (
        `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`
      )).join('');
    }

    setFieldVisible('d-loan', !capabilities.document_customer_id, !capabilities.document_customer_id);
    setFieldVisible('d-customer', Boolean(capabilities.document_customer_id), Boolean(capabilities.document_customer_id));
    setFieldVisible('d-file', Boolean(capabilities.document_file_name), Boolean(capabilities.document_file_name));
    const statusField = document.getElementById('d-status');
    const statusGroup = document.getElementById('doc-status-field');
    const statusNote = document.getElementById('doc-status-note');
    if (statusGroup) statusGroup.hidden = !capabilities.document_verification_status;
    if (statusField) statusField.disabled = !capabilities.document_verification_status;
    if (statusNote) statusNote.hidden = Boolean(capabilities.document_verification_status);

    const documentFilter = document.getElementById('doc-filter');
    if (documentFilter && !capabilities.document_verification_status) {
      documentFilter.innerHTML = '<option value="all">All Status</option><option value="Not tracked">Not tracked</option>';
    }
  }

  function refreshSelectors() {
    renderSelect('l-customer', state.customers.map((customer) => ({ id: customer.id, label: customer.customer_name })), 'Select customer');
    renderSelect('l-type', state.loan_types.map((type) => ({ id: type.id, label: type.type_name })), 'Select loan type');
    renderSelect('p-loan', state.loans.map((loan) => ({ id: loan.id, label: `Loan #${loan.id} - ${getCustomerName(loan.customer_id)}` })), 'Select a loan');
    renderSelect('d-loan', state.loans.map((loan) => ({ id: loan.id, label: `Loan #${loan.id} - ${getCustomerName(loan.customer_id)}` })), 'Select a loan');
    renderSelect('d-customer', state.customers.map((customer) => ({ id: customer.id, label: customer.customer_name })), 'Select a customer');
    renderSelect('fn-custId', state.customers.map((customer) => ({ id: customer.id, label: `${customer.customer_name} (${customer.email})` })), 'Select customer');
  }

  function renderAll() {
    renderDashboard();
    renderCustomers();
    renderLoanTypes();
    renderLoans();
    renderPayments();
    renderDocuments();
    renderReports();
    renderSubqueries();
    renderSchema();
    refreshSelectors();
  }

  async function loadData() {
    try {
      const result = await window.mysqlDb.getData();
      Object.assign(state, result);
      applyDatabaseCapabilities();
    } catch (error) {
      showToast(`Unable to load data from MySQL: ${error.message}`, 'error');
    }
    renderAll();
  }

  function bindForms() {
    const customerForm = document.getElementById('customerForm');
    if (customerForm) {
      customerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = {
          customer_name: document.getElementById('c-name').value.trim(),
          phone: document.getElementById('c-phone').value.trim(),
          email: document.getElementById('c-email').value.trim(),
          address: document.getElementById('c-address').value.trim(),
        };
        if (state.capabilities.customer_date_of_birth) {
          payload.date_of_birth = document.getElementById('c-dob').value;
        }
        if (!payload.customer_name || !payload.email) {
          showToast('Customer name and email are required.', 'error');
          return;
        }
        if (state.capabilities.customer_date_of_birth_required && !payload.date_of_birth) {
          showToast('Date of birth is required by the existing database.', 'error');
          return;
        }
        if (state.capabilities.customer_phone_required && !payload.phone) {
          showToast('Phone is required by the existing database.', 'error');
          return;
        }
        let saved;
        try {
          saved = await window.mysqlDb.insert('customers', payload);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.customers.push(saved);
        customerForm.reset();
        renderAll();
        showToast('Customer registered.', 'success');
      });
    }

    const loanTypeForm = document.getElementById('loanTypeForm');
    if (loanTypeForm) {
      loanTypeForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = {
          type_name: document.getElementById('lt-name').value.trim(),
          interest_rate: Number(document.getElementById('lt-rate').value),
          max_amount: Number(document.getElementById('lt-max').value),
        };
        let saved;
        try {
          saved = await window.mysqlDb.insert('loan_types', payload);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.loan_types.push(saved);
        loanTypeForm.reset();
        renderAll();
        showToast('Loan type added.', 'success');
      });
    }

    const loanForm = document.getElementById('loanForm');
    if (loanForm) {
      loanForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = {
          customer_id: Number(document.getElementById('l-customer').value),
          loan_type_id: Number(document.getElementById('l-type').value),
          loan_amount: Number(document.getElementById('l-amount').value),
          application_date: document.getElementById('l-date').value,
          status: document.getElementById('l-status').value,
        };
        if (state.capabilities.loan_term) {
          payload.loan_term = Number(document.getElementById('l-term').value);
        }
        let saved;
        try {
          saved = await window.mysqlDb.insert('loans', payload);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.loans.push(saved);
        loanForm.reset();
        renderAll();
        showToast('Loan applied.', 'success');
      });
    }

    const paymentForm = document.getElementById('paymentForm');
    if (paymentForm) {
      paymentForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = {
          loan_id: Number(document.getElementById('p-loan').value),
          amount: Number(document.getElementById('p-amount').value),
          payment_date: document.getElementById('p-date').value,
          payment_status: document.getElementById('p-status').value,
        };
        if (state.capabilities.payment_method) {
          payload.method = document.getElementById('p-method').value;
        }
        let saved;
        try {
          saved = await window.mysqlDb.addPayment(payload);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.payments.push(saved);
        paymentForm.reset();
        renderAll();
        showToast('Payment recorded.', 'success');
      });
    }

    const docForm = document.getElementById('docForm');
    if (docForm) {
      docForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        const payload = {
          document_type: document.getElementById('d-type').value,
          submitted_date: document.getElementById('d-date').value,
        };
        if (state.capabilities.document_customer_id) {
          payload.customer_id = Number(document.getElementById('d-customer').value);
        } else {
          payload.loan_id = Number(document.getElementById('d-loan').value);
        }
        if (state.capabilities.document_file_name) {
          payload.file_name = document.getElementById('d-file').value.trim();
        }
        if (state.capabilities.document_verification_status) {
          payload.verification_status = document.getElementById('d-status').value;
        }
        let saved;
        try {
          saved = await window.mysqlDb.insert('documents', payload);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.documents.push(saved);
        docForm.reset();
        renderAll();
        showToast('Document uploaded.', 'success');
      });
    }

    document.getElementById('loan-search')?.addEventListener('input', renderLoans);
    document.getElementById('loan-filter-status')?.addEventListener('change', renderLoans);
    document.getElementById('doc-filter')?.addEventListener('change', renderDocuments);
    document.getElementById('qlRefresh')?.addEventListener('click', () => showToast('Query log refreshed.'));
    document.getElementById('exportReportsPdf')?.addEventListener('click', () => {
      const generatedAt = document.getElementById('reportGeneratedAt');
      if (generatedAt) {
        generatedAt.textContent = `Generated ${new Date().toLocaleString()}`;
      }
      window.print();
    });

    document.getElementById('logoutBtn')?.addEventListener('click', () => {
      localStorage.removeItem(sessionKey);
      window.location.href = 'login.html';
    });

    document.addEventListener('click', async (event) => {
      const target = event.target.closest('[data-remove-customer]');
      if (target) {
        const id = Number(target.getAttribute('data-remove-customer'));
        try {
          await window.mysqlDb.delete('customers', id);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.customers = state.customers.filter((customer) => Number(customer.id) !== id);
        renderAll();
        return;
      }

      const typeTarget = event.target.closest('[data-remove-loan-type]');
      if (typeTarget) {
        const id = Number(typeTarget.getAttribute('data-remove-loan-type'));
        try {
          await window.mysqlDb.delete('loan_types', id);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.loan_types = state.loan_types.filter((type) => Number(type.id) !== id);
        renderAll();
        return;
      }

      const loanTarget = event.target.closest('[data-remove-loan]');
      if (loanTarget) {
        const id = Number(loanTarget.getAttribute('data-remove-loan'));
        try {
          await window.mysqlDb.delete('loans', id);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.loans = state.loans.filter((loan) => Number(loan.id) !== id);
        renderAll();
        return;
      }

      const docTarget = event.target.closest('[data-remove-document]');
      if (docTarget) {
        const id = Number(docTarget.getAttribute('data-remove-document'));
        try {
          await window.mysqlDb.delete('documents', id);
        } catch (error) {
          showToast(error.message, 'error');
          return;
        }
        state.documents = state.documents.filter((doc) => Number(doc.id) !== id);
        renderAll();
      }
    });

    const navLinks = document.querySelectorAll('.nav-link[data-page]');
    navLinks.forEach((link) => {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        navLinks.forEach((item) => item.classList.toggle('active', item === link));
        const pageName = link.getAttribute('data-page');
        document.querySelectorAll('.page').forEach((page) => {
          page.classList.toggle('active', page.id === `page-${pageName}`);
        });
        const title = document.getElementById('topbarTitle');
        if (title) {
          title.textContent = link.textContent.trim();
        }
      });
    });

    document.getElementById('menuBtn')?.addEventListener('click', () => {
      const sidebar = document.getElementById('sidebar');
      sidebar?.classList.toggle('open');
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = loadSession();
    if (!user) return;
    setUserPill(user);
    bindForms();
    await loadData();
  });
})();
