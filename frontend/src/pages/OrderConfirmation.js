import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';
import { useSession } from '../contexts/SessionContext';

const OrderConfirmation = () => {
  const { currentEmployee, resetSession } = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    const timer = setTimeout(() => {
      resetSession();
      navigate('/employee-select');
    }, 3000);

    return () => clearTimeout(timer);
  }, [resetSession, navigate]);

  const firstName = currentEmployee?.first_name || 'Guest';

  return (
    <div className="flex h-dvh items-center justify-center overflow-y-auto bg-white p-4 sm:p-8">
      <div className="text-center max-w-2xl">
        <div className="flex items-center justify-center mb-8 animate-bounce">
          <CheckCircle className="h-20 w-20 text-emerald-600 sm:h-32 sm:w-32" strokeWidth={2} />
        </div>
        <h1 className="mb-4 text-4xl font-bold text-slate-900 sm:mb-6 sm:text-6xl" style={{fontFamily: 'Outfit'}}>
          Thank you, {firstName}!
        </h1>
        <p className="text-xl text-slate-600 sm:text-3xl" style={{fontFamily: 'DM Sans'}}>
          Your order has been successfully recorded.
        </p>
      </div>
    </div>
  );
};

export default OrderConfirmation;
