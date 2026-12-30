<?php

namespace App\Http\Controllers\Api;

use App\Models\Campus;
use App\Models\CampusBankAccount;
use App\Models\Expense;
use App\Models\ExtraIncome;
use App\Models\FeePayment;
use App\Models\GeneratedVoucher;
use App\Models\Student;
use App\Models\SuspenseEntry;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Routing\Controllers\HasMiddleware;
use Illuminate\Routing\Controllers\Middleware;
use Illuminate\Support\Facades\DB;

class FinanceDashboardController extends BaseController implements HasMiddleware
{
    public static function middleware(): array
    {
        return [
            new Middleware('role:super_admin|finance_manager', only: ['stats']),
        ];
    }

    public function stats(Request $request)
    {
        try {
            $campusId = $request->filled('campus_id') ? (int) $request->input('campus_id') : null;
            $includeStruckOff = filter_var($request->input('include_struck_off', true), FILTER_VALIDATE_BOOLEAN);

            $filterType = $request->input('filter_type', 'all');
            $dateStart = null;
            $dateEnd = null;
            if ($filterType === 'monthly' && $request->filled('month')) {
                $parsed = Carbon::createFromFormat('Y-m', $request->input('month'));
                $dateStart = $parsed->copy()->startOfMonth();
                $dateEnd = $parsed->copy()->endOfMonth();
            } elseif ($filterType === 'date_range') {
                if ($request->filled('start_date')) {
                    $dateStart = Carbon::parse($request->input('start_date'))->startOfDay();
                }
                if ($request->filled('end_date')) {
                    $dateEnd = Carbon::parse($request->input('end_date'))->endOfDay();
                }
            }

            // 1. Student Statistics (all campuses or filtered campus)
            $totalStudents = Student::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->count();
            $statusBreakdown = Student::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->select('status', DB::raw('count(*) as total'))
                ->groupBy('status')
                ->pluck('total', 'status');

            $campuses = Campus::withoutGlobalScopes()->whereNull('deleted_at')->select('id', 'name', 'code')->orderBy('name')->get()->keyBy('id');

            $studentsByCampus = Student::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->select('campus_id', DB::raw('count(*) as total'))
                ->groupBy('campus_id')
                ->get()
                ->map(fn($row) => [
                    'campus_id' => $row->campus_id,
                    'campus_name' => $campuses->get($row->campus_id)?->name ?? 'Unassigned',
                    'total' => (int) $row->total,
                ])
                ->sortByDesc('total')
                ->values();

            // 2. Fee & Voucher Statistics (excluding carried_forward to avoid double-counting)
            $vouchers = GeneratedVoucher::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('due_date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('due_date', '<=', $dateEnd))
                ->when(!$includeStruckOff, function ($q) {
                    $q->where(function ($sub) {
                        $sub->where('status', 'paid')
                            ->orWhereDoesntHave('student', fn($sq) => $sq->withoutGlobalScopes()->whereIn('status', ['Struck Off', 'struck_off']));
                    });
                })
                ->where('status', '!=', 'carried_forward')
                ->get(['id', 'campus_id', 'amount', 'fine_amount', 'discount_amount', 'arrears_amount', 'balance_amount', 'status', 'due_date']);

            $totalReceivable = 0.0;
            $previousReceivables = 0.0;
            $outstandingBalance = 0.0;
            $totalReceived = 0.0;

            $vouchersTotalCount = $vouchers->count();
            $vouchersPaidCount = 0;
            $vouchersPaidAmount = 0.0;
            $vouchersUnpaidCount = 0;
            $vouchersUnpaidAmount = 0.0;
            $vouchersPartialCount = 0;
            $vouchersPartialAmount = 0.0;
            $vouchersOverdueCount = 0;
            $vouchersOverdueAmount = 0.0;

            $today = Carbon::now()->startOfDay();
            $campusFeeMap = [];
            $monthlyFeeMap = [];

            foreach ($vouchers as $v) {
                $currentExpected = (float) $v->amount + (float) $v->fine_amount - (float) $v->discount_amount;
                $arrears = (float) $v->arrears_amount;
                $receivable = $currentExpected + $arrears;
                $balance = (float) $v->balance_amount;
                $received = max(0.0, $receivable - $balance);

                $totalReceivable += $receivable;
                $previousReceivables += $arrears;
                $outstandingBalance += $balance;
                $totalReceived += $received;

                if ($v->status === 'paid') {
                    $vouchersPaidCount++;
                    $vouchersPaidAmount += $receivable;
                } elseif ($v->status === 'partial') {
                    $vouchersPartialCount++;
                    $vouchersPartialAmount += $balance;
                } else {
                    $vouchersUnpaidCount++;
                    $vouchersUnpaidAmount += $balance;
                }

                if ($v->status !== 'paid' && $v->due_date && Carbon::parse($v->due_date)->lt($today)) {
                    $vouchersOverdueCount++;
                    $vouchersOverdueAmount += $balance;
                }

                // Campus-wise aggregation
                $cId = $v->campus_id ?? 0;
                if (!isset($campusFeeMap[$cId])) {
                    $campusFeeMap[$cId] = [
                        'campus_id' => $cId,
                        'campus_name' => $campuses->get($cId)?->name ?? 'Unknown Campus',
                        'voucher_amount' => 0.0,
                        'arrears' => 0.0,
                        'receivable' => 0.0,
                        'received' => 0.0,
                        'outstanding' => 0.0,
                        'vouchers_count' => 0,
                    ];
                }
                $campusFeeMap[$cId]['voucher_amount'] += $currentExpected;
                $campusFeeMap[$cId]['arrears'] += $arrears;
                $campusFeeMap[$cId]['receivable'] += $receivable;
                $campusFeeMap[$cId]['received'] += $received;
                $campusFeeMap[$cId]['outstanding'] += $balance;
                $campusFeeMap[$cId]['vouchers_count']++;

                // Monthly aggregation
                if ($v->due_date) {
                    $monthKey = Carbon::parse($v->due_date)->format('Y-m');
                    $monthLabel = Carbon::parse($v->due_date)->format('M Y');
                    if (!isset($monthlyFeeMap[$monthKey])) {
                        $monthlyFeeMap[$monthKey] = [
                            'month_key' => $monthKey,
                            'name' => $monthLabel,
                            'receivable' => 0.0,
                            'received' => 0.0,
                            'outstanding' => 0.0,
                        ];
                    }
                    $monthlyFeeMap[$monthKey]['receivable'] += $receivable;
                    $monthlyFeeMap[$monthKey]['received'] += $received;
                    $monthlyFeeMap[$monthKey]['outstanding'] += $balance;
                }
            }

            ksort($monthlyFeeMap);
            $monthlyFeeTrend = array_values(array_slice($monthlyFeeMap, -12));

            $campusFeeBreakdown = collect(array_values($campusFeeMap))->map(function ($row) {
                $row['recovery_rate'] = $row['receivable'] > 0
                    ? round(($row['received'] / $row['receivable']) * 100, 1)
                    : 0;
                return $row;
            })->sortByDesc('receivable')->values();

            $feeRecoveryRate = $totalReceivable > 0
                ? round(($totalReceived / $totalReceivable) * 100, 1)
                : 0;

            $priorPendingBalance = 0.0;
            if ($dateStart) {
                $priorPendingBalance = (float) GeneratedVoucher::withoutGlobalScopes()
                    ->whereNull('deleted_at')
                    ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                    ->where('status', '!=', 'carried_forward')
                    ->where('status', '!=', 'paid')
                    ->where('due_date', '<', $dateStart)
                    ->when(!$includeStruckOff, function ($q) {
                        $q->whereDoesntHave('student', fn($sq) => $sq->withoutGlobalScopes()->whereIn('status', ['Struck Off', 'struck_off']));
                    })
                    ->sum('balance_amount');
            }

            // 3. Bank Account & Suspense Statistics
            $bankAccounts = CampusBankAccount::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->with('campus:id,name')
                ->get();

            $paymentsByCampus = FeePayment::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('payment_date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('payment_date', '<=', $dateEnd))
                ->select('campus_id', DB::raw('SUM(amount) as total_deposited'))
                ->groupBy('campus_id')
                ->pluck('total_deposited', 'campus_id');

            $suspenseByBank = SuspenseEntry::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('deposit_date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('deposit_date', '<=', $dateEnd))
                ->select(
                    'campus_bank_account_id',
                    DB::raw('SUM(CASE WHEN status != "RECONCILED" THEN amount ELSE 0 END) as pending_amount'),
                    DB::raw('SUM(CASE WHEN status = "RECONCILED" THEN amount ELSE 0 END) as reconciled_amount'),
                    DB::raw('COUNT(CASE WHEN status != "RECONCILED" THEN 1 END) as pending_count')
                )
                ->groupBy('campus_bank_account_id')
                ->get()
                ->keyBy('campus_bank_account_id');

            $totalBankBalance = 0.0;
            $totalSuspensePending = 0.0;
            $totalSuspenseReconciled = 0.0;
            $seenCampuses = [];

            $bankAccountStats = $bankAccounts->map(function ($acc) use ($campuses, $paymentsByCampus, $suspenseByBank, &$totalBankBalance, &$totalSuspensePending, &$totalSuspenseReconciled, &$seenCampuses) {
                $deposited = 0.0;
                if (!isset($seenCampuses[$acc->campus_id])) {
                    $deposited = (float) ($paymentsByCampus->get($acc->campus_id) ?? 0);
                    $seenCampuses[$acc->campus_id] = true;
                }
                $suspenseRow = $suspenseByBank->get($acc->id);
                $pendingSuspense = (float) ($suspenseRow->pending_amount ?? 0);
                $reconciledSuspense = (float) ($suspenseRow->reconciled_amount ?? 0);
                $pendingCount = (int) ($suspenseRow->pending_count ?? 0);
                $availableBalance = $deposited + $pendingSuspense;

                $totalBankBalance += $availableBalance;
                $totalSuspensePending += $pendingSuspense;
                $totalSuspenseReconciled += $reconciledSuspense;

                return [
                    'id' => $acc->id,
                    'campus_name' => $campuses->get($acc->campus_id)?->name ?? 'Unknown',
                    'bank_name' => $acc->bank_name,
                    'account_title' => $acc->account_title,
                    'account_number' => $acc->account_number,
                    'is_active' => (bool) $acc->is_active,
                    'deposited_amount' => $deposited,
                    'suspense_amount' => $pendingSuspense,
                    'reconciled_amount' => $reconciledSuspense,
                    'pending_suspense_count' => $pendingCount,
                    'available_balance' => $availableBalance,
                ];
            })->values();

            // 4. Overall Financial Overview (Extra Income, Expenses, Net Cash Flow)
            $totalFeePaymentsCollected = (float) FeePayment::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('payment_date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('payment_date', '<=', $dateEnd))
                ->sum('amount');
            $totalExtraIncome = (float) ExtraIncome::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('date', '<=', $dateEnd))
                ->sum('amount');
            $totalExpenses = (float) Expense::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('expense_date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('expense_date', '<=', $dateEnd))
                ->where('status', '!=', 'rejected')
                ->sum('amount');

            $netCashPosition = ($totalFeePaymentsCollected + $totalExtraIncome) - $totalExpenses;

            // Recent Payments & Suspense Entries
            $recentPayments = FeePayment::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->when($campusId, fn($q) => $q->where('campus_id', $campusId))
                ->when($dateStart, fn($q) => $q->where('payment_date', '>=', $dateStart))
                ->when($dateEnd, fn($q) => $q->where('payment_date', '<=', $dateEnd))
                ->with(['student:id,first_name,last_name,admission_number', 'campus:id,name'])
                ->latest('payment_date')
                ->limit(6)
                ->get(['id', 'student_id', 'campus_id', 'voucher_number', 'amount', 'payment_method', 'payment_date']);

            return $this->sendResponse([
                'campuses' => $campuses->values(),
                'selected_campus_id' => $campusId,
                'student_stats' => [
                    'total' => $totalStudents,
                    'enrolled' => (int) $statusBreakdown->get('Enrolled', 0),
                    'struck_off' => (int) $statusBreakdown->get('Struck Off', 0),
                    'passed_out' => (int) $statusBreakdown->get('Passed Out', 0),
                    'promoted' => (int) $statusBreakdown->get('Promoted', 0),
                    'transferred' => (int) $statusBreakdown->get('Transferred', 0),
                    'pending' => (int) $statusBreakdown->get('Pending', 0),
                    'status_breakdown' => $statusBreakdown,
                    'by_campus' => $studentsByCampus,
                ],
                'fee_stats' => [
                    'total_receivable' => round($totalReceivable, 2),
                    'total_received' => round($totalReceived, 2),
                    'outstanding_balance' => round($outstandingBalance, 2),
                    'previous_receivables' => round($previousReceivables, 2),
                    'prior_pending_balance' => round($priorPendingBalance, 2),
                    'fee_recovery_rate' => $feeRecoveryRate,
                    'by_campus' => $campusFeeBreakdown,
                    'monthly_trend' => $monthlyFeeTrend,
                ],
                'voucher_stats' => [
                    'total_count' => $vouchersTotalCount,
                    'total_amount' => round($totalReceivable, 2),
                    'paid_count' => $vouchersPaidCount,
                    'paid_amount' => round($vouchersPaidAmount, 2),
                    'unpaid_count' => $vouchersUnpaidCount,
                    'unpaid_amount' => round($vouchersUnpaidAmount, 2),
                    'partial_count' => $vouchersPartialCount,
                    'partial_amount' => round($vouchersPartialAmount, 2),
                    'overdue_count' => $vouchersOverdueCount,
                    'overdue_amount' => round($vouchersOverdueAmount, 2),
                ],
                'bank_stats' => [
                    'total_available_balance' => round($totalBankBalance, 2),
                    'total_suspense_amount' => round($totalSuspensePending, 2),
                    'total_reconciled_amount' => round($totalSuspenseReconciled, 2),
                    'accounts_count' => $bankAccounts->count(),
                    'accounts' => $bankAccountStats,
                ],
                'financial_overview' => [
                    'total_fee_collected' => round($totalFeePaymentsCollected, 2),
                    'total_extra_income' => round($totalExtraIncome, 2),
                    'total_expenses' => round($totalExpenses, 2),
                    'net_cash_position' => round($netCashPosition, 2),
                    'total_campuses' => $campuses->count(),
                    'recent_payments' => $recentPayments,
                ],
            ], 'Finance dashboard statistics retrieved successfully.');
        } catch (\Exception $e) {
            return $this->sendError('Failed to load finance dashboard stats.', ['error' => $e->getMessage()], 500);
        }
    }
}
