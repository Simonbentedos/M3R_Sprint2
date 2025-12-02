import React, { useState, useEffect } from 'react';
import './AddTransactionModal.css';
import { useAuth } from '../context/AuthContext';
import api from '../api';
import { CURRENCY } from '../utils/format';

const expenseCategories = [
  'Food & Dining',
  'Shopping',
  'Transportation',
  'Bills & Utilities',
  'Entertainment',
  'Healthcare',
  'Education',
  'Travel',
  'Other',
];

const incomeCategories = [
  'Salary',
  'Allowance',
  'Commission',
  'Gift',
  'Business/Freelance',
  'Investment',
  'Others',
];

const EditTransactionModal = ({ transaction, onClose, onSuccess }) => {
  const { token } = useAuth();
  const [type, setType] = useState(transaction.type || 'expense');
  const [amount, setAmount] = useState(
    typeof transaction.amount === 'number'
      ? transaction.amount.toFixed(2)
      : String(transaction.amount || '0.00')
  );
  const [category, setCategory] = useState(transaction.category || '');
  const [description, setDescription] = useState(transaction.description || '');
  const [date, setDate] = useState(
    transaction.date
      ? new Date(transaction.date).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0]
  );
  const [accountId, setAccountId] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchAccounts = async () => {
    try {
      const response = await api.get('/accounts');
      const list = response.data || [];
      setAccounts(list);

      if (transaction.account_id) {
        setAccountId(transaction.account_id);
      } else if (list.length > 0) {
        setAccountId(list[0].account_id);
      }
    } catch (err) {
      console.error('Error fetching accounts:', err);
    }
  };

  useEffect(() => {
    const list = type === 'income' ? incomeCategories : expenseCategories;
    if (!category || !list.includes(category)) {
      setCategory(list[0] || '');
    }
  }, [type]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (!category || category.trim() === '') {
        setError('Category is required');
        setLoading(false);
        return;
      }

      const payload = {
        type,
        amount: parseFloat(amount),
        category: category.trim(),
        description: description && description.trim() ? description.trim() : null,
        date,
        account_id: accountId || null,
      };

      await api.put(`/transactions/${transaction.id}`, payload);
      onSuccess();
    } catch (err) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err?.message ||
        'Failed to update transaction.';
      setError(msg);
      console.error('Error updating transaction:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleAmountChange = (e) => {
    const value = e.target.value;
    if (value === '' || /^\d*\.?\d*$/.test(value)) {
      setAmount(value);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Edit Transaction</h2>
          <button className="modal-close" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="modal-description">
          Update the details of this income or expense transaction.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="transaction-type-toggle">
            <button
              type="button"
              className={`toggle-btn ${type === 'expense' ? 'active' : ''}`}
              onClick={() => setType('expense')}
            >
              Expense
            </button>
            <button
              type="button"
              className={`toggle-btn ${type === 'income' ? 'active' : ''}`}
              onClick={() => setType('income')}
            >
              Income
            </button>
          </div>

          <div className="form-group">
            <label htmlFor="amount">
              Amount <span style={{ color: 'red' }}>*</span>
            </label>
            <div className="amount-input-container">
              <span className="currency-symbol">{CURRENCY}</span>
              <input
                type="text"
                id="amount"
                className="amount-input"
                value={amount}
                onChange={handleAmountChange}
                placeholder="0.00"
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="account">Account</label>
            <select
              id="account"
              className="form-select"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {accounts.map((acc) => (
                <option key={acc.account_id} value={acc.account_id}>
                  {acc.account_name} ({acc.account_type})
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="category">
              Category <span style={{ color: 'red' }}>*</span>
            </label>
            <select
              id="category"
              className="form-select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              required
            >
              <option value="">Select a category</option>
              {(type === 'income' ? incomeCategories : expenseCategories).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              className="form-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What was this transaction for?"
              rows="3"
            />
          </div>

          <div className="form-group">
            <label htmlFor="date">
              Date <span style={{ color: 'red' }}>*</span>
            </label>
            <div className="date-input-container">
              <input
                type="date"
                id="date"
                className="date-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
              <span className="date-icon"></span>
            </div>
          </div>

          {error && <div className="error-message">{error}</div>}

          <div className="modal-actions">
            <button type="button" className="btn-cancel" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-submit" disabled={loading}>
              {loading ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditTransactionModal;


