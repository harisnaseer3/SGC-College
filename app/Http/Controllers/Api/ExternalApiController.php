<?php

namespace App\Http\Controllers\Api;

use App\Models\Student;
use App\Models\GeneratedVoucher;
use App\Models\FeePayment;
use App\Models\ExtraIncome;
use App\Models\Expense;
use App\Models\Campus;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Carbon\Carbon;

class ExternalApiController extends BaseController
{
    /**
     * Get detailed amounts and statistics for external integration.
     */
    public function stats(Request $request)
    {
        try {
            $campusId      = $request->input('campus_id');
            $startDate     = $request->input('start_date');
            $endDate       = $request->input('end_date');
            $month         = $request->input('month');
            $intakeSession = $request->input('intake_session');
            $batchId       = $request->input('academic_batch_id');

            // If month is specified (e.g. "2026-08"), override start/end date
            if ($month && preg_match('/^\d{4}-\d{2}$/', $month)) {
                $startDate = Carbon::parse($month . '-01')->startOfMonth()->toDateString();
                $endDate   = Carbon::parse($month . '-01')->endOfMonth()->toDateString();
            }

            // --- 1. Generated Vouchers & Fee Financials ---
            $vouchersQuery = GeneratedVoucher::query()
                ->where('status', '!=', 'carried_forward');

            if ($campusId) {
                $vouchersQuery->where('campus_id', $campusId);
            }
            if ($startDate && $endDate) {
                $vouchersQuery->whereBetween('due_date', [$startDate, $endDate]);
            }
            if ($intakeSession || $batchId) {
                $vouchersQuery->whereHas('student', function ($q) use ($intakeSession, $batchId) {
                    if ($intakeSession) {
                        $q->where('intake_session', $intakeSession);
                    }
                    if ($batchId) {
                        $q->where('academic_batch_id', $batchId);
                    }
                });
            }

            $vouchers = (clone $vouchersQuery)->get();

            $totalBilledFee    = 0.00;
            $totalArrearsFee   = 0.00;
            $totalOutstanding  = 0.00;
            $totalCollectedFee = 0.00;

            foreach ($vouchers as $v) {
                $currentExpected    = (float)$v->amount + (float)$v->fine_amount - (float)$v->discount_amount;
                $currentArrears     = (float)$v->arrears_amount;
                $currentReceivable  = $currentExpected + $currentArrears;
                $currentBalance     = (float)$v->balance_amount;
                $currentReceived    = max(0.00, $currentReceivable - $currentBalance);

                $totalBilledFee    += $currentExpected;
                $totalArrearsFee   += $currentArrears;
                $totalOutstanding  += $currentBalance;
                $totalCollectedFee += $currentReceived;
            }

            // --- 2. Voucher Counts ---
            $voucherCountsQuery = GeneratedVoucher::query();
            if ($campusId) {
                $voucherCountsQuery->where('campus_id', $campusId);
            }
            if ($startDate && $endDate) {
                $voucherCountsQuery->whereBetween('due_date', [$startDate, $endDate]);
            }

            $voucherStats = $voucherCountsQuery
                ->selectRaw('COUNT(*) as total')
                ->selectRaw('SUM(CASE WHEN status = "paid" THEN 1 ELSE 0 END) as paid')
                ->selectRaw('SUM(CASE WHEN status = "partial" THEN 1 ELSE 0 END) as partial')
                ->selectRaw('SUM(CASE WHEN status = "unpaid" THEN 1 ELSE 0 END) as unpaid')
                ->selectRaw('SUM(CASE WHEN status = "carried_forward" THEN 1 ELSE 0 END) as carried_forward')
                ->selectRaw('SUM(CASE WHEN status != "paid" AND status != "carried_forward" AND due_date < ? THEN 1 ELSE 0 END) as overdue', [now()->startOfDay()])
                ->first();

            // --- 3. Extra Income ---
            $incomeQuery = ExtraIncome::query();
            if ($campusId) {
                $incomeQuery->where('campus_id', $campusId);
            }
            if ($startDate && $endDate) {
                $incomeQuery->whereBetween('date', [$startDate, $endDate]);
            }
            $totalExtraIncome = (float) $incomeQuery->sum('amount');

            // --- 4. Extra Expenses ---
            $expenseQuery = Expense::query();
            if ($campusId) {
                $expenseQuery->where('campus_id', $campusId);
            }
            if ($startDate && $endDate) {
                $expenseQuery->whereBetween('expense_date', [$startDate, $endDate]);
            }
            $totalExtraExpense = (float) $expenseQuery->sum('amount');

            // --- 5. Revenue & Net Cashflow ---
            $totalRevenue = $totalCollectedFee + $totalExtraIncome;
            $netCashflow  = $totalRevenue - $totalExtraExpense;

            // --- 6. Student Statistics ---
            $studentQuery = Student::query();
            if ($campusId) {
                $studentQuery->where('campus_id', $campusId);
            }
            if ($intakeSession) {
                $studentQuery->where('intake_session', $intakeSession);
            }
            if ($batchId) {
                $studentQuery->where('academic_batch_id', $batchId);
            }

            $studentCounts = (clone $studentQuery)
                ->select('status', DB::raw('count(*) as total'))
                ->groupBy('status')
                ->pluck('total', 'status');

            $genderBreakdown = (clone $studentQuery)
                ->select('gender', DB::raw('count(*) as total'))
                ->whereNotNull('gender')
                ->groupBy('gender')
                ->pluck('total', 'gender');

            // Count new admissions created in the date range if filtered
            $newAdmissionsQuery = (clone $studentQuery);
            if ($startDate && $endDate) {
                $newAdmissionsQuery->whereBetween('created_at', [
                    Carbon::parse($startDate)->startOfDay(),
                    Carbon::parse($endDate)->endOfDay()
                ]);
            }
            $newAdmissionsCount = $newAdmissionsQuery->count();

            // --- 7. Campus Breakdown ---
            $campuses = Campus::select('id', 'name', 'code')->get()->map(function ($c) use ($startDate, $endDate) {
                $cVal = GeneratedVoucher::where('campus_id', $c->id)
                    ->where('status', '!=', 'carried_forward')
                    ->when($startDate && $endDate, fn($q) => $q->whereBetween('due_date', [$startDate, $endDate]))
                    ->get();

                $cBilled = 0.00;
                $cOutstanding = 0.00;
                $cCollected = 0.00;
                foreach ($cVal as $v) {
                    $exp = (float)$v->amount + (float)$v->fine_amount - (float)$v->discount_amount;
                    $rec = $exp + (float)$v->arrears_amount;
                    $bal = (float)$v->balance_amount;
                    $cBilled += $exp;
                    $cOutstanding += $bal;
                    $cCollected += max(0.00, $rec - $bal);
                }

                $cIncome = (float) ExtraIncome::where('campus_id', $c->id)
                    ->when($startDate && $endDate, fn($q) => $q->whereBetween('date', [$startDate, $endDate]))
                    ->sum('amount');

                $cExpense = (float) Expense::where('campus_id', $c->id)
                    ->when($startDate && $endDate, fn($q) => $q->whereBetween('expense_date', [$startDate, $endDate]))
                    ->sum('amount');

                $enrolledStudents = Student::where('campus_id', $c->id)->where('status', 'Enrolled')->count();

                return [
                    'campus_id'         => $c->id,
                    'campus_name'       => $c->name,
                    'campus_code'       => $c->code,
                    'total_billed_fee'  => round($cBilled, 2),
                    'total_collected'   => round($cCollected, 2),
                    'total_outstanding' => round($cOutstanding, 2),
                    'extra_income'      => round($cIncome, 2),
                    'extra_expense'     => round($cExpense, 2),
                    'net_revenue'       => round(($cCollected + $cIncome) - $cExpense, 2),
                    'enrolled_students' => $enrolledStudents,
                ];
            });

            return $this->sendResponse([
                'financial_summary' => [
                    'total_billed_fee'      => round($totalBilledFee, 2),
                    'total_arrears_fee'     => round($totalArrearsFee, 2),
                    'total_collected_fee'   => round($totalCollectedFee, 2),
                    'total_outstanding_fee' => round($totalOutstanding, 2),
                    'total_extra_income'    => round($totalExtraIncome, 2),
                    'total_extra_expense'   => round($totalExtraExpense, 2),
                    'total_revenue'         => round($totalRevenue, 2),
                    'net_cashflow'          => round($netCashflow, 2),
                    'currency'              => 'PKR',
                ],
                'voucher_stats' => [
                    'total'           => (int)($voucherStats->total ?? 0),
                    'paid'            => (int)($voucherStats->paid ?? 0),
                    'partial'         => (int)($voucherStats->partial ?? 0),
                    'unpaid'          => (int)($voucherStats->unpaid ?? 0),
                    'carried_forward' => (int)($voucherStats->carried_forward ?? 0),
                    'overdue'         => (int)($voucherStats->overdue ?? 0),
                ],
                'student_stats' => [
                    'total'                  => (int) $studentCounts->sum(),
                    'enrolled'               => (int) ($studentCounts->get('Enrolled', 0)),
                    'pending'                => (int) ($studentCounts->get('Pending', 0)),
                    'promoted'               => (int) ($studentCounts->get('Promoted', 0)),
                    'transferred'            => (int) ($studentCounts->get('Transferred', 0)),
                    'passed_out'             => (int) ($studentCounts->get('Passed Out', 0)),
                    'struck_off'             => (int) ($studentCounts->get('Struck Off', 0)),
                    'new_admissions_in_period' => (int) $newAdmissionsCount,
                    'gender_breakdown'       => $genderBreakdown,
                ],
                'campus_breakdown' => $campuses,
                'filters' => [
                    'campus_id'      => $campusId,
                    'start_date'     => $startDate,
                    'end_date'       => $endDate,
                    'month'          => $month,
                    'intake_session' => $intakeSession,
                    'batch_id'       => $batchId,
                ],
                'timestamp' => now()->toIso8601String(),
            ], 'External system statistics retrieved successfully.');

        } catch (\Exception $e) {
            return $this->sendError('Failed to fetch external stats.', ['error' => $e->getMessage()], 500);
        }
    }

    /**
     * Compact amounts endpoint focused purely on financial balances.
     */
    public function amounts(Request $request)
    {
        try {
            $campusId  = $request->input('campus_id');
            $startDate = $request->input('start_date');
            $endDate   = $request->input('end_date');
            $month     = $request->input('month');

            if ($month && preg_match('/^\d{4}-\d{2}$/', $month)) {
                $startDate = Carbon::parse($month . '-01')->startOfMonth()->toDateString();
                $endDate   = Carbon::parse($month . '-01')->endOfMonth()->toDateString();
            }

            $vouchersQuery = GeneratedVoucher::where('status', '!=', 'carried_forward');

            if ($campusId) {
                $vouchersQuery->where('campus_id', $campusId);
            }
            if ($startDate && $endDate) {
                $vouchersQuery->whereBetween('due_date', [$startDate, $endDate]);
            }

            $vouchers = $vouchersQuery->get();

            $totalBilledFee    = 0.00;
            $totalOutstanding  = 0.00;
            $totalCollectedFee = 0.00;

            foreach ($vouchers as $v) {
                $exp = (float)$v->amount + (float)$v->fine_amount - (float)$v->discount_amount;
                $rec = $exp + (float)$v->arrears_amount;
                $bal = (float)$v->balance_amount;

                $totalBilledFee    += $exp;
                $totalOutstanding  += $bal;
                $totalCollectedFee += max(0.00, $rec - $bal);
            }

            $incomeQuery = ExtraIncome::query();
            $expenseQuery = Expense::query();

            if ($campusId) {
                $incomeQuery->where('campus_id', $campusId);
                $expenseQuery->where('campus_id', $campusId);
            }
            if ($startDate && $endDate) {
                $incomeQuery->whereBetween('date', [$startDate, $endDate]);
                $expenseQuery->whereBetween('expense_date', [$startDate, $endDate]);
            }

            $totalExtraIncome  = (float) $incomeQuery->sum('amount');
            $totalExtraExpense = (float) $expenseQuery->sum('amount');
            $totalRevenue      = $totalCollectedFee + $totalExtraIncome;
            $netCashflow       = $totalRevenue - $totalExtraExpense;

            return $this->sendResponse([
                'billed_fee'      => round($totalBilledFee, 2),
                'collected_fee'   => round($totalCollectedFee, 2),
                'outstanding_fee' => round($totalOutstanding, 2),
                'extra_income'    => round($totalExtraIncome, 2),
                'extra_expense'   => round($totalExtraExpense, 2),
                'total_revenue'   => round($totalRevenue, 2),
                'net_cashflow'    => round($netCashflow, 2),
                'currency'        => 'PKR',
                'timestamp'       => now()->toIso8601String(),
            ], 'External amounts retrieved successfully.');

        } catch (\Exception $e) {
            return $this->sendError('Failed to fetch external amounts.', ['error' => $e->getMessage()], 500);
        }
    }

    /**
     * Campus-Wise Fee Recovery Breakdown with per-student/voucher payment evidence for ERP (Tovus).
     */
    public function campusFeeRecovery(Request $request)
    {
        try {
            $campusId = $request->filled('campus_id') ? (int) $request->input('campus_id') : null;
            $includeStruckOff = filter_var($request->input('include_struck_off', true), FILTER_VALIDATE_BOOLEAN);

            $filterType = $request->input('filter_type', 'all');
            $dateStart = null;
            $dateEnd = null;
            if ($filterType === 'monthly' && $request->filled('month')) {
                $parsed = \Carbon\Carbon::createFromFormat('Y-m', $request->input('month'));
                $dateStart = $parsed->copy()->startOfMonth();
                $dateEnd = $parsed->copy()->endOfMonth();
            } elseif ($filterType === 'date_range') {
                if ($request->filled('start_date')) {
                    $dateStart = \Carbon\Carbon::parse($request->input('start_date'))->startOfDay();
                }
                if ($request->filled('end_date')) {
                    $dateEnd = \Carbon\Carbon::parse($request->input('end_date'))->endOfDay();
                }
            }

            $campuses = Campus::withoutGlobalScopes()->whereNull('deleted_at')->select('id', 'name', 'code')->get()->keyBy('id');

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
                ->with(['student' => fn($q) => $q->withoutGlobalScopes()->select('id', 'first_name', 'last_name', 'admission_number', 'roll_number', 'status')])
                ->orderBy('due_date', 'desc')
                ->get(['id', 'campus_id', 'student_id', 'voucher_number', 'amount', 'fine_amount', 'discount_amount', 'arrears_amount', 'balance_amount', 'status', 'due_date']);

            $voucherNumbers = $vouchers->pluck('voucher_number')->filter()->unique()->values();
            $paymentsByVoucher = \App\Models\FeePayment::withoutGlobalScopes()
                ->whereNull('deleted_at')
                ->whereIn('voucher_number', $voucherNumbers)
                ->get(['id', 'student_id', 'voucher_number', 'receipt_number', 'amount', 'payment_method', 'transaction_id', 'payment_date'])
                ->groupBy('voucher_number');

            $campusMap = [];
            $totalVouchersAmount = 0.0;
            $totalArrears = 0.0;
            $totalReceivable = 0.0;
            $totalReceived = 0.0;
            $totalBalance = 0.0;

            foreach ($vouchers as $v) {
                $voucherAmt = (float) $v->amount + (float) $v->fine_amount - (float) $v->discount_amount;
                $arrears = (float) $v->arrears_amount;
                $receivable = $voucherAmt + $arrears;
                $balance = (float) $v->balance_amount;
                $received = max(0.0, $receivable - $balance);

                $totalVouchersAmount += $voucherAmt;
                $totalArrears += $arrears;
                $totalReceivable += $receivable;
                $totalReceived += $received;
                $totalBalance += $balance;

                $cId = $v->campus_id ?? 0;
                if (!isset($campusMap[$cId])) {
                    $campusMap[$cId] = [
                        'campus_id' => $cId,
                        'campus_name' => $campuses->get($cId)?->name ?? 'Unknown Campus',
                        'vouchers_count' => 0,
                        'voucher_amount' => 0.0,
                        'arrears' => 0.0,
                        'receivable' => 0.0,
                        'received' => 0.0,
                        'balance' => 0.0,
                        'vouchers' => [],
                    ];
                }

                $campusMap[$cId]['vouchers_count']++;
                $campusMap[$cId]['voucher_amount'] += $voucherAmt;
                $campusMap[$cId]['arrears'] += $arrears;
                $campusMap[$cId]['receivable'] += $receivable;
                $campusMap[$cId]['received'] += $received;
                $campusMap[$cId]['balance'] += $balance;

                $studentName = $v->student ? trim($v->student->first_name . ' ' . $v->student->last_name) : 'Unknown Student';
                $vPayments = ($paymentsByVoucher->get($v->voucher_number) ?? collect())->map(fn($p) => [
                    'receipt_number' => $p->receipt_number,
                    'amount' => round((float) $p->amount, 2),
                    'payment_method' => $p->payment_method,
                    'transaction_id' => $p->transaction_id,
                    'payment_date' => $p->payment_date ? \Carbon\Carbon::parse($p->payment_date)->format('Y-m-d') : null,
                ])->values();

                $campusMap[$cId]['vouchers'][] = [
                    'voucher_number' => $v->voucher_number,
                    'student_id' => $v->student_id,
                    'student_name' => $studentName,
                    'admission_number' => $v->student?->admission_number,
                    'roll_number' => $v->student?->roll_number,
                    'due_date' => $v->due_date ? \Carbon\Carbon::parse($v->due_date)->format('Y-m-d') : null,
                    'status' => $v->status,
                    'voucher_amount' => round($voucherAmt, 2),
                    'arrears_amount' => round($arrears, 2),
                    'receivable_amount' => round($receivable, 2),
                    'paid_amount' => round($received, 2),
                    'balance_amount' => round($balance, 2),
                    'payments' => $vPayments,
                ];
            }

            $campusList = collect(array_values($campusMap))->map(function ($row) {
                $row['voucher_amount'] = round($row['voucher_amount'], 2);
                $row['arrears'] = round($row['arrears'], 2);
                $row['receivable'] = round($row['receivable'], 2);
                $row['received'] = round($row['received'], 2);
                $row['balance'] = round($row['balance'], 2);
                $row['recovery_rate'] = $row['receivable'] > 0
                    ? round(($row['received'] / $row['receivable']) * 100, 1)
                    : 0;
                return $row;
            })->sortByDesc('receivable')->values();

            return $this->sendResponse([
                'currency' => 'PKR',
                'timestamp' => now()->toIso8601String(),
                'summary' => [
                    'total_vouchers' => $vouchers->count(),
                    'total_vouchers_amount' => round($totalVouchersAmount, 2),
                    'total_arrears' => round($totalArrears, 2),
                    'total_receivable' => round($totalReceivable, 2),
                    'total_received' => round($totalReceived, 2),
                    'total_balance' => round($totalBalance, 2),
                    'recovery_rate' => $totalReceivable > 0 ? round(($totalReceived / $totalReceivable) * 100, 1) : 0,
                ],
                'campuses' => $campusList,
            ], 'Campus-wise fee recovery breakdown retrieved successfully.');
        } catch (\Exception $e) {
            return $this->sendError('Failed to fetch campus fee recovery breakdown.', ['error' => $e->getMessage()], 500);
        }
    }
}
