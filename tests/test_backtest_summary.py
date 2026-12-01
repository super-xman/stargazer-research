# -*- coding: utf-8 -*-
"""Unit tests for BacktestEngine.compute_summary()."""

import unittest
from dataclasses import dataclass

from src.core.backtest_engine import BacktestEngine


@dataclass
class FakeRow:
    eval_status: str = "completed"
    position_recommendation: str = "long"
    outcome: str = "win"
    direction_correct: bool | None = True
    stock_return_pct: float | None = 1.0
    simulated_return_pct: float | None = 1.0
    hit_stop_loss: bool | None = False
    hit_take_profit: bool | None = False
    first_hit: str | None = "neither"
    first_hit_trading_days: int | None = None
    operation_advice: str | None = "买入"


class BacktestSummaryTestCase(unittest.TestCase):
    def test_trigger_rates_use_applicable_denominators(self) -> None:
        # One row has stop-loss configured, one row doesn't.
        rows = [
            FakeRow(hit_stop_loss=True, hit_take_profit=None, first_hit="stop_loss"),
            FakeRow(hit_stop_loss=None, hit_take_profit=True, first_hit="take_profit"),
        ]

        summary = BacktestEngine.compute_summary(
            results=rows,
            scope="stock",
            code="600519",
            eval_window_days=3,
            engine_version="v1",
        )

        # stop_loss_trigger_rate denominator should be 1 (only applicable row)
        self.assertEqual(summary["stop_loss_trigger_rate"], 100.0)

        # take_profit_trigger_rate denominator should be 1 (only applicable row)
        self.assertEqual(summary["take_profit_trigger_rate"], 100.0)

        # ambiguous_rate denominator should be 2 (any target applicable)
        self.assertEqual(summary["ambiguous_rate"], 0.0)

    def test_separates_offensive_long_return_defensive_avoidance_and_excess_return(self) -> None:
        rows = [
            FakeRow(
                position_recommendation="long",
                outcome="win",
                direction_correct=True,
                stock_return_pct=8.0,
                simulated_return_pct=10.0,
                operation_advice="买入",
            ),
            FakeRow(
                position_recommendation="cash",
                outcome="loss",
                direction_correct=False,
                stock_return_pct=-12.0,
                simulated_return_pct=0.0,
                operation_advice="观望",
            ),
            FakeRow(
                position_recommendation="cash",
                outcome="loss",
                direction_correct=False,
                stock_return_pct=4.0,
                simulated_return_pct=0.0,
                operation_advice="卖出",
            ),
        ]

        summary = BacktestEngine.compute_summary(
            results=rows,
            scope="overall",
            code="__overall__",
            eval_window_days=10,
            engine_version="v1.1",
        )

        self.assertEqual(summary["avg_stock_return_pct"], 0.0)
        self.assertAlmostEqual(summary["avg_simulated_return_pct"], 3.3333, places=4)
        self.assertAlmostEqual(summary["excess_return_pct"], 3.3333, places=4)
        # Long offensive return is undiluted by 0% cash rows:
        self.assertEqual(summary["avg_long_return_pct"], 10.0)
        # Cash avoidance: 1 of 2 cash calls avoided loss (-12% vs +4%), average avoided = (+12 - 4)/2 = +4.0%
        self.assertEqual(summary["cash_avoid_count"], 1)
        self.assertEqual(summary["cash_avoid_rate_pct"], 50.0)
        self.assertEqual(summary["avg_cash_avoided_pct"], 4.0)


if __name__ == "__main__":
    unittest.main()

