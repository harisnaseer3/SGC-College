import React, { useState, useEffect } from 'react';
import { useLocation, Link } from 'react-router-dom';
import SidebarItem from './SidebarItem';
import { useAuth } from '../../contexts/AuthContext';

const Sidebar = ({ isMobileOpen, setIsMobileOpen }) => {
    const { logout, user } = useAuth();
    const location = useLocation();
    const [openSubmenu, setOpenSubmenu] = useState(null);
    const [isCollapsed, setIsCollapsed] = useState(false);
    
    const isSuperAdmin = user?.roles?.some(role => role.name === 'super_admin');
    const isFinanceManager = user?.roles?.some(role => role.name === 'finance_manager');
    const canViewFinanceDashboard = isSuperAdmin || isFinanceManager;
    const canViewLogs = user?.roles?.some(role => ['super_admin', 'org_admin'].includes(role.name));

    const menuItems = [
        { path: '/dashboard', name: 'Dashboard', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
        ...(canViewFinanceDashboard ? [{ path: '/finance-dashboard', name: 'Finance Dashboard', icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z' }] : []),
        ...(isSuperAdmin ? [{ path: '/organizations', name: 'Organizations', icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' }] : []),
        { path: '/users', name: 'Users', icon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z' },
        ...(isSuperAdmin ? [{ path: '/roles', name: 'Roles & Permissions', icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z' }] : []),
        { 
            path: '/academic', 
            name: 'Academic', 
            icon: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253',
            subItems: [
                { name: 'Programs', path: '/academic/programs' },
                { name: 'Courses', path: '/academic/courses' },
                { name: 'Batches', path: '/academic/batches' },
            ]
        },
        { 
            path: '/fees', 
            name: 'Fees', 
            icon: 'M12 8c-1.657 0-3 1.343-3 3s1.343 3 3 3 3-1.343 3-3-1.343-3-3-3z M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2z M12 20c-4.411 0-8-3.589-8-8s3.589-8 8-8 8 3.589 8 8-3.589 8-8 8z',
            subItems: [
                { name: 'Fee Heads', path: '/fees/heads' },
                { name: 'Fee Structures', path: '/fees/structures' },
                { name: 'Fine Policies', path: '/fees/policies' },
                { name: 'Student Ledgers', path: '/fees/ledgers' },
                { name: 'Generated Vouchers', path: '/fees/vouchers-list' },
                { name: 'Fee Deposit', path: '/fees/deposit' },
                { name: 'Fee Receipts', path: '/fees/receipts' },
                { name: 'Suspense Entries', path: '/fees/suspense' },
                { name: 'Misc Fee Operations', path: '/fees/billing' },
            ]
        },
        { 
            path: '/finance', 
            name: 'Finance', 
            icon: 'M12 8c-1.657 0-3 1.343-3 3s1.343 3 3 3 3-1.343 3-3-1.343-3-3-3z M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2z M12 20c-4.411 0-8-3.589-8-8s3.589-8 8-8 8 3.589 8 8-3.589 8-8 8z',
            subItems: [
                { name: 'Extra Income', path: '/extra-income' },
                { name: 'Extra Expense', path: '/extra-expense' },
            ]
        },
        { path: '/admissions', name: 'Students', icon: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z' },
        { 
            path: '/reports', 
            name: 'Reports', 
            icon: 'M9 17v-2m3 2v-4m3 2v-6m-8 2.5L12 10.5l4.5 4.5m1.5-1.5V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2v-3.5M9 5h6',
            subItems: [
                { name: 'Admissions By Date', path: '/reports/admissions-by-date' },
                { name: 'Extra Income', path: '/reports/extra-income-by-date' },
                { name: 'Extra Expense', path: '/reports/extra-expense-by-date' },
                { name: 'Fee Defaulters', path: '/reports/fee-defaulters' },
                { name: 'Fee Collection', path: '/reports/fee-collection' },
                { name: 'Student Fee Summary', path: '/reports/student-fee-summary' },
                { name: 'Suspense Entries', path: '/reports/suspense-entries' }
            ]
        },
        { 
            path: '/system', 
            name: 'System', 
            icon: 'M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01',
            subItems: [
                { name: 'Backups', path: '/system/backups' },
                { name: 'Recycle Bin', path: '/system/recycle-bin' },
                ...(canViewLogs ? [{ name: 'Activity Logs', path: '/activity-logs' }] : [])
            ]
        },
        { path: '/profile', name: 'Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z' },
    ];

    useEffect(() => {
        // Auto-expand the submenu that contains the current active path
        const activeSubmenu = menuItems.find(item => 
            item.subItems && location.pathname.startsWith(item.path)
        );
        if (activeSubmenu) {
            setOpenSubmenu(activeSubmenu.path);
        }
        // Auto-close sidebar on mobile after navigation
        if (setIsMobileOpen) {
            setIsMobileOpen(false);
        }
    }, [location.pathname]);

    const handleToggleSubmenu = (path) => {
        setOpenSubmenu(prev => prev === path ? null : path);
    };

    return (
        <aside className={`bg-slate-100 h-screen flex flex-col border-r border-slate-200 shrink-0 transition-all duration-300 ${isCollapsed ? 'md:w-20' : 'md:w-72'} w-72 print:hidden fixed md:static inset-y-0 left-0 z-50 transform ${isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'} md:transform-none`}>
            <div className={`flex items-center border-b border-slate-200 ${isCollapsed ? 'p-3 flex-col gap-3 justify-center' : 'px-4 py-4 justify-between'}`}>
                <Link to="/dashboard" className="flex items-center gap-3 hover:opacity-80 transition-opacity">
                    <img 
                        src="/assets/images/logo.png" 
                        alt="Logo" 
                        className="w-9 h-9 object-contain shrink-0"
                    />
                    {!isCollapsed && <span className="text-slate-900 font-bold text-lg tracking-tight whitespace-nowrap">SGC Education</span>}
                </Link>
                
                <div className="flex items-center gap-1">
                    {/* Desktop Collapse Toggle Button (Icon Only) */}
                    <button 
                        onClick={() => setIsCollapsed(!isCollapsed)} 
                        className="hidden md:flex p-2 text-slate-500 hover:text-indigo-600 hover:bg-slate-200/60 rounded-xl transition-all"
                        title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
                    >
                        <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            {isCollapsed ? (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                            ) : (
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                            )}
                        </svg>
                    </button>

                    {/* Mobile Close Button */}
                    <button 
                        onClick={() => setIsMobileOpen(false)}
                        className="md:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl"
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            </div>
            
            <nav className={`flex-1 overflow-y-auto space-y-2 ${isCollapsed ? 'p-2' : 'p-4'}`}>
                {menuItems.map((item) => (
                    <SidebarItem 
                        key={item.path} 
                        {...item} 
                        isOpen={openSubmenu === item.path}
                        isCollapsed={isCollapsed}
                        onToggle={() => {
                            if (isCollapsed) setIsCollapsed(false);
                            handleToggleSubmenu(item.path);
                        }}
                    />
                ))}
            </nav>
        </aside>
    );
};

export default Sidebar;
