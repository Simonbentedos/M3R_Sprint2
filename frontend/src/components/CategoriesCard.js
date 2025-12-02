import React from 'react';
import './CategoriesCard.css';
import { formatCurrency, CURRENCY } from '../utils/format';

const CategoriesCard = ({ categories }) => {
  const hasCategories = categories && categories.length > 0;

  return (
    <div className="categories-card">
      <div className="categories-header">
        <h3 className="card-title">Top Spending Categories</h3>
      </div>
      <div className="categories-content">
        {hasCategories ? (
          <div className="categories-list">
            {categories.map((category, index) => (
              <div key={index} className="category-item">
                <span className="category-name">{category.name}</span>
                <span className="category-amount">{`${CURRENCY}${formatCurrency(category.total)}`}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <p className="empty-message">No expenses recorded this month</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default CategoriesCard;


