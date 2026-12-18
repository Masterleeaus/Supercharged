<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$errors = [];
foreach (['System/Domains/Bookkeeping','System/Domains/Accounting'] as $relative) {
    $base = $root . '/' . $relative;
    if (! is_dir($base)) { $errors[] = 'missing domain tree: ' . $relative; continue; }
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($base));
    foreach ($it as $file) {
        if (! $file->isFile() || $file->getExtension() !== 'php') continue;
        $source = (string) file_get_contents($file->getPathname());
        if (str_contains($source, 'App\\Extensions\\Crm\\System\\Domains\\Bookkeeping')) $errors[] = 'old owner namespace remains: ' . $file->getPathname();
    }
}
foreach ([
    'extension.json','extension.manifest.json','AGENT_UPGRADE_PROMPT.md','CODEE_ARTIFACT.txt','CAPABILITIES.json',
    'System/Tenancy/LedgerCompanyContext.php','System/Domains/Accounting/ChartOfAccountCatalog.php','System/Domains/Accounting/ChartOfAccountsService.php',
    'System/Domains/Accounting/JournalEntryValidator.php','System/Domains/Accounting/JournalService.php','System/Http/Controllers/JournalController.php',
    'database/migrations/2026_08_19_000001_canonicalize_titan_ledger_company_tenancy.php',
    'database/migrations/2026_08_19_000002_create_titan_ledger_chart_of_accounts.php',
    'database/migrations/2026_08_20_000003_create_titan_ledger_journals.php',
    'System/Domains/Accounting/AccountingPeriodPolicy.php','System/Domains/Accounting/FinancialYearCalendar.php','System/Domains/Accounting/AccountingPeriodService.php',
    'System/Http/Controllers/AccountingPeriodController.php','database/migrations/2026_08_20_000004_create_titan_ledger_financial_periods.php','bin/verify-pass4.php',
    'System/CommandBus/LedgerCommandDefinitionRegistry.php','System/CommandBus/LedgerCommandSubmissionService.php','System/CommandBus/LedgerCommandAdapter.php','System/CommandBus/LedgerDomainReceiptService.php',
    'System/CommandBus/LedgerCommandBusGatewayContract.php','System/CommandBus/HostLedgerCommandBusGateway.php','System/CommandBus/UnavailableLedgerCommandBusGateway.php',
    'System/Navigation/TitanLedgerNavigation.php','System/Navigation/HostNavigationRegistrar.php','System/Navigation/MenuSyncService.php','System/Console/SyncLedgerHostCommand.php',
    'System/Http/Controllers/LedgerWorkspaceController.php','System/Http/Middleware/EnsureLedgerSuperAdmin.php','resources/views/workspace/index.blade.php',
    'database/migrations/2026_08_20_000005_create_titan_ledger_command_receipts.php','bin/verify-pass5.php',
    'System/Signal/LedgerFinancialEventCatalog.php','System/Signal/LedgerSignalEnvelope.php','System/Signal/LedgerSignalOutboxService.php',
    'System/Signal/LedgerSignalGatewayContract.php','System/Signal/HostLedgerSignalGateway.php','System/Signal/UnavailableLedgerSignalGateway.php',
    'System/Console/DrainLedgerSignalsCommand.php','database/migrations/2026_08_20_000006_create_titan_ledger_signal_outbox.php',
    'resources/signal/ledger-financial-event.schema.json','resources/signal/event-catalog.json','bin/verify-pass6.php',
    'System/Governance/LedgerGovernanceEvidenceService.php','System/Rewind/LedgerRewindSource.php','System/Rewind/LedgerRewindProjector.php',
    'database/migrations/2026_08_20_000007_add_titan_ledger_governance_evidence.php','resources/rewind/source-manifest.json','bin/verify-pass7.php',
    'System/Integrations/Crm/CrmInvoiceFact.php','System/Integrations/Crm/CrmInvoiceJournalMapper.php','System/Integrations/Crm/CrmInvoiceAccountingService.php','System/Integrations/Crm/CrmInvoiceAccountingPort.php',
    'database/migrations/2026_08_20_000008_create_titan_ledger_crm_invoice_postings.php','resources/crm/invoice-accounting-contract.v1.json','bin/verify-pass8.php',
    'System/Integrations/TitanPay/TitanPaySettlementFact.php','System/Integrations/TitanPay/TitanPaySettlementJournalMapper.php','System/Integrations/TitanPay/TitanPaySettlementService.php','System/Integrations/TitanPay/TitanPaySettlementPort.php',
    'database/migrations/2026_08_20_000009_create_titan_ledger_payment_settlements.php','resources/titan-pay/settlement-accounting-contract.v1.json','bin/verify-pass9.php',
    'System/Domains/Receivables/ReceivableBalanceCalculator.php','System/Domains/Receivables/ReceivableAgingPolicy.php','System/Domains/Receivables/ReceivableCollectionPolicy.php','System/Domains/Receivables/ReceivableProjectionService.php','System/Domains/Receivables/ReceivableCollectionService.php',
    'System/Http/Controllers/ReceivableController.php','database/migrations/2026_08_20_000010_create_titan_ledger_receivables.php','resources/receivables/receivables-contract.v1.json','bin/verify-pass10.php',
    'System/Integrations/Spend/SpendAccountingFact.php','System/Integrations/Spend/SpendAccountingJournalMapper.php','System/Integrations/Spend/SpendAccountingService.php','System/Integrations/Spend/SpendAccountingPort.php',
    'System/Domains/Payables/PayableBalanceCalculator.php','System/Domains/Payables/PayableAgingPolicy.php','System/Domains/Payables/PayableProjectionService.php','System/Http/Controllers/PayableController.php',
    'database/migrations/2026_08_20_000011_create_titan_ledger_payables_and_spend.php','resources/payables/payables-contract.v1.json','bin/verify-pass11.php',
    'System/Integrations/Banking/BankStatementFact.php','System/Integrations/Banking/BankReconciliationPort.php','System/Domains/Reconciliation/ReconciliationMatcher.php','System/Domains/Reconciliation/ReconciliationBalanceVerifier.php','System/Domains/Reconciliation/BankReconciliationService.php','System/Http/Controllers/ReconciliationController.php',
    'database/migrations/2026_08_20_000012_create_titan_ledger_bank_reconciliation.php','resources/banking/bank-reconciliation-contract.v1.json','bin/verify-pass12.php',
    'System/Domains/Tax/AustralianGstTreatmentCatalog.php','System/Domains/Tax/GstBasCalculator.php','System/Domains/Tax/GstSnapshotPolicy.php','System/Domains/Tax/GstTaxLedgerService.php','System/Integrations/Tax/GstTaxLedgerReadPort.php','System/Http/Controllers/TaxLedgerController.php','database/migrations/2026_08_20_000013_create_titan_ledger_gst_tax_snapshots.php','resources/tax/gst-tax-ledger-contract.v1.json','bin/verify-pass13.php',
    'System/Domains/Reporting/FinancialStatementCalculator.php','System/Domains/Reporting/ComparativePeriodResolver.php','System/Domains/Reporting/FinancialStatementService.php','System/Domains/Reporting/FinancialReportSnapshotPolicy.php','System/Domains/Reporting/FinancialReportSnapshotService.php','System/Integrations/Reporting/FinancialReportingReadPort.php','System/Http/Controllers/FinancialReportingController.php','database/migrations/2026_08_20_000014_create_titan_ledger_financial_report_snapshots.php','resources/reporting/financial-reporting-contract.v1.json','bin/verify-pass14.php',
    'System/Domains/Forecasting/CashflowForecastCalculator.php','System/Domains/Forecasting/ProfitabilityCalculator.php','System/Domains/Forecasting/ForecastVarianceCalculator.php','System/Domains/Forecasting/CashflowForecastService.php','System/Domains/Forecasting/ProfitabilityService.php','System/Domains/Forecasting/ForecastSnapshotPolicy.php','System/Domains/Forecasting/ForecastSnapshotService.php','System/Integrations/Forecasting/CashflowForecastingReadPort.php','System/Http/Controllers/ForecastingController.php','database/migrations/2026_08_20_000015_create_titan_ledger_forecast_snapshots.php','resources/forecasting/cashflow-forecasting-contract.v1.json','bin/verify-pass15.php',
    'System/Domains/Tax/GstAdjustmentCalculator.php','System/Domains/Tax/GstAdjustmentPolicy.php','System/Domains/Tax/GstTaxAdjustmentService.php','database/migrations/2026_08_21_000018_create_titan_ledger_gst_adjustments.php','resources/tax/advanced-gst-bas-contract.v2.json','tests/Installer176ManifestContractTest.php','tests/AdvancedGstAdjustmentCalculatorTest.php','tests/GstAdjustmentPolicyTest.php','tests/Step3AdvancedGstSourceContractTest.php','bin/verify-step3.php',
    'System/Domains/Accounting/YearEndCloseCalculator.php','System/Domains/Accounting/FinancialYearCloseChecklist.php','System/Domains/Accounting/FinancialYearCloseService.php','System/Integrations/Accounting/FinancialYearCloseReadPort.php','System/Http/Controllers/FinancialYearCloseController.php','database/migrations/2026_08_21_000017_create_titan_ledger_financial_year_closes.php','resources/accounting/financial-year-close-contract.v1.json','tests/YearEndCloseCalculatorTest.php','tests/FinancialYearCloseChecklistTest.php','tests/FiscalCloseReportingContinuityTest.php','tests/Step2FiscalYearCloseSourceContractTest.php','bin/verify-step2.php',
    'System/Domains/Banking/FinancialAccountRegistryService.php','System/Domains/Banking/MultiAccountBankingFact.php','System/Domains/Banking/MultiAccountBankingJournalMapper.php','System/Domains/Banking/ClearingBalancePolicy.php','System/Domains/Banking/MultiAccountBankingService.php','System/Integrations/Banking/MultiAccountBankingReadPort.php','System/Http/Controllers/MultiAccountBankingController.php','database/migrations/2026_08_21_000019_create_titan_ledger_multi_account_banking.php','resources/banking/multi-account-banking-contract.v1.json','tests/MultiAccountBankingFactTest.php','tests/MultiAccountBankingJournalMapperTest.php','tests/ClearingBalancePolicyTest.php','tests/Step4MultiAccountBankingSourceContractTest.php','bin/verify-step4.php',
    'System/Domains/Reconciliation/AdvancedReconciliationMatcher.php','System/Domains/Reconciliation/BankStatementDuplicatePolicy.php','System/Domains/Reconciliation/TransferRecognition.php','System/Domains/Reconciliation/ReconciliationAdjustmentJournalMapper.php','System/Domains/Reconciliation/ReconciliationAdjustmentService.php','System/Integrations/Banking/AdvancedReconciliationPort.php','database/migrations/2026_08_21_000020_create_titan_ledger_advanced_reconciliation.php','resources/banking/advanced-reconciliation-contract.v1.json','tests/AdvancedReconciliationMatcherTest.php','tests/BankStatementDuplicatePolicyTest.php','tests/ReconciliationAdjustmentJournalMapperTest.php','tests/Step5AdvancedReconciliationSourceContractTest.php','bin/verify-step5.php',
    'HOST_CERTIFICATION_GATE.json','System/Certification/ProductionTriggerCatalog.php','System/Certification/LedgerProductionDatabaseHardener.php','System/Certification/LedgerProductionCertificationService.php','System/Console/CertifyLedgerProductionCommand.php','database/migrations/2026_08_21_000016_harden_titan_ledger_production.php','resources/certification/production-host-contract.v1.json','tests/ProductionTriggerCatalogTest.php','tests/RollbackRetentionContractTest.php','tests/GatewayAvailabilityHardeningTest.php','tests/ProductionCrossModuleAuditTest.php','tests/ProductionCertificationSourceContractTest.php','bin/verify-step1.php',
] as $required) if (! is_file($root . '/' . $required)) $errors[] = 'missing ' . $required;

$manifest = json_decode((string) file_get_contents($root . '/extension.manifest.json'), true);
if (($manifest['data']['tenant_key'] ?? null) !== 'company_id') $errors[] = 'canonical tenant key is not company_id';
if ((int) ($manifest['cumulative_pass'] ?? ($manifest['upgrade']['pass'] ?? 0)) < 20) $errors[] = 'artifact is earlier than cumulative Pass 20 / new-plan Step 5';
if (($manifest['titan_architecture']['command_execution'] ?? null) !== 'titan_command_bus_only') $errors[] = 'command execution is not Titan Command Bus only';
if (($manifest['titan_architecture']['signal'] ?? null) !== 'durable_outbox_to_titan_signal') $errors[] = 'Signal architecture is not durable outbox to Titan Signal';

$coaMigration = (string) file_get_contents($root . '/database/migrations/2026_08_19_000002_create_titan_ledger_chart_of_accounts.php');
if (str_contains($coaMigration, "Schema::create('acc_coa'") || str_contains($coaMigration, "Schema::create('chart_of_accounts'")) $errors[] = 'legacy/ambiguous COA schema creation detected';

if ($errors) { fwrite(STDERR, "FAIL\n - " . implode("\n - ", $errors) . "\n"); exit(1); }
echo "PASS Titan Ledger extraction contract\n";
