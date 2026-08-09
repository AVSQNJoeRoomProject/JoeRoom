import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const SessionContext = createContext();

const TIMEOUT_DURATION = 60000; // 60 seconds

export const SessionProvider = ({ children }) => {
  const [currentEmployee, setCurrentEmployee] = useState(null);
  const [cart, setCart] = useState([]);
  const [lastActivity, setLastActivity] = useState(Date.now());

  const resetSession = useCallback(() => {
    setCurrentEmployee(null);
    setCart([]);
    setLastActivity(Date.now());
  }, []);

  const updateActivity = useCallback(() => {
    setLastActivity(Date.now());
  }, []);

  const selectEmployee = useCallback((employee) => {
    setCurrentEmployee(employee);
    setCart([]);
    setLastActivity(Date.now());
  }, []);

  const updateCurrentEmployee = useCallback((employee) => {
    setCurrentEmployee((current) => current ? { ...current, ...employee } : current);
  }, []);

  const addToCart = useCallback((item) => {
    setCart(prev => {
      const existing = prev.find(i => i.id === item.id);
      if (existing) {
        return prev.map(i => 
          i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [...prev, { ...item, quantity: 1 }];
    });
    setLastActivity(Date.now());
  }, []);

  const removeFromCart = useCallback((itemId) => {
    setCart(prev => prev.filter(i => i.id !== itemId));
    setLastActivity(Date.now());
  }, []);

  const updateQuantity = useCallback((itemId, quantity) => {
    if (quantity <= 0) {
      removeFromCart(itemId);
    } else {
      setCart(prev => prev.map(i => 
        i.id === itemId ? { ...i, quantity } : i
      ));
    }
    setLastActivity(Date.now());
  }, [removeFromCart]);

  const clearCart = useCallback(() => {
    setCart([]);
    setLastActivity(Date.now());
  }, []);

  // Auto timeout
  useEffect(() => {
    if (!currentEmployee) return;

    const interval = setInterval(() => {
      const timeSinceActivity = Date.now() - lastActivity;
      if (timeSinceActivity >= TIMEOUT_DURATION) {
        resetSession();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [currentEmployee, lastActivity, resetSession]);

  const value = {
    currentEmployee,
    cart,
    selectEmployee,
    updateCurrentEmployee,
    resetSession,
    updateActivity,
    addToCart,
    removeFromCart,
    updateQuantity,
    clearCart,
    cartTotal: cart.reduce((sum, item) => sum + (item.price * item.quantity), 0)
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
};

export const useSession = () => {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('useSession must be used within SessionProvider');
  }
  return context;
};
