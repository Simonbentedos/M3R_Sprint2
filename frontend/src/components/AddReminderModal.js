import React, { useState, useEffect } from 'react';
import axios from 'axios';
import './AddReminderModal.css';
import { useAuth } from '../context/AuthContext';
import { CURRENCY } from '../utils/format';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

// Predefined expense categories (same as in AddTransactionModal)
const PREDEFINED_EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Shopping',
  'Transportation',
  'Bills & Utilities',
  'Entertainment',
  'Healthcare',
  'Education',
  'Travel',
  'Other'
];

const AddReminderModal = ({ onClose, onSuccess }) => {
  const { token } = useAuth();
  const [categoryName, setCategoryName] = useState('');
  const [amount, setAmount] = useState('0.00');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(() => {
    const date = new Date();
    date.setMonth(date.getMonth() + 1);
    return date.toISOString().split('T')[0];
  });
  const [existingCategories, setExistingCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchExistingCategories();
  }, []);

  const fetchExistingCategories = async () => {
    try {
      // Fetch existing expense categories from database
      const response = await axios.get(`${API_URL}/categories?type=expense`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const expenseCategories = (response.data || []).filter(
        cat => cat.category_type && cat.category_type.toLowerCase().trim() === 'expense'
      );
      setExistingCategories(expenseCategories.map(cat => cat.category_name));
    } catch (err) {
      console.error('Error fetching categories:', err);
      setExistingCategories([]);
    }
  };

  // Combine predefined categories with any custom expense categories from database
  const allCategories = [...new Set([...PREDEFINED_EXPENSE_CATEGORIES, ...existingCategories])].sort();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (!categoryName || !amount || !startDate || !endDate) {
        setError('All required fields must be filled');
        setLoading(false);
        return;
      }

      if (new Date(startDate) > new Date(endDate)) {
        setError('Start date must be before end date');
        setLoading(false);
        return;
      }

      // Check for overlapping budgets
      try {
        const overlapCheck = await axios.get(`${API_URL}/budgets/check-overlap`, {
          headers: { Authorization: `Bearer ${token}` },
          params: { category_name: categoryName, start_date: startDate, end_date: endDate }
        });

        if (overlapCheck.data.hasOverlap) {
          setError('A budget for this category already exists in the selected date range');
          setLoading(false);
          return;
        }
      } catch (overlapErr) {
        // If overlap check fails, continue anyway (backend will also check)
        console.warn('Overlap check failed:', overlapErr);
      }

      const budgetData = {
        category_name: categoryName,
        amount_limit: parseFloat(amount),
        category_type: 'expense',
        start_date: startDate,
        end_date: endDate,
        description: description.trim() || null
      };

      await axios.post(`${API_URL}/budgets`, budgetData, {
        headers: { Authorization: `Bearer ${token}` }
      });
      onSuccess();
    } catch (err) {
      const errorMsg = err?.response?.data?.error || 'Failed to add budget. Please try again.';
      setError(errorMsg);
      console.error('Error adding budget:', err);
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
          <h2 className="modal-title">Add Budget</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <p className="modal-description">
          Set up a budget limit for a specific spending category.
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="categoryName">Category <span style={{color: 'red'}}>*</span></label>
            <select
              id="categoryName"
              className="form-select"
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              required
            >
              <option value="">Select a category</option>
              {allCategories.map((catName) => (
                <option key={catName} value={catName}>
                  {catName}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="amount">Amount Limit <span style={{color: 'red'}}>*</span></label>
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
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              className="form-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe this budget (optional)"
              rows="3"
            />
          </div>

          <div className="form-group">
            <label htmlFor="startDate">Start Date <span style={{color: 'red'}}>*</span></label>
            <div className="date-input-container">
              <input
                type="date"
                id="startDate"
                className="date-input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
              <span className="date-icon">📅</span>
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="endDate">End Date <span style={{color: 'red'}}>*</span></label>
            <div className="date-input-container">
              <input
                type="date"
                id="endDate"
                className="date-input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
              <span className="date-icon">📅</span>
            </div>
          </div>

          {error && <div className="error-message">{error}</div>}

          <div className="modal-actions">
            <button type="button" className="btn-cancel" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-submit" disabled={loading}>
              {loading ? 'Adding...' : 'Add Budget'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddReminderModal;


