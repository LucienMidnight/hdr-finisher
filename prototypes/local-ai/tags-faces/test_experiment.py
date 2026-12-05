import unittest

from eval_shared import fit_threshold, iou, match_faces


class ExperimentChecks(unittest.TestCase):
    def test_calibration_does_not_use_half_of_equal_score_tie(self):
        self.assertIsNone(fit_threshold([(0.8, True), (0.7, True), (0.7, False)]))

    def test_threshold_keeps_recall_only_inside_precision_gate(self):
        cases = [(0.9, True), (0.8, True), (0.7, True), (0.6, False), (0.5, True)]
        self.assertEqual(fit_threshold(cases), 0.7)

    def test_no_positive_does_not_create_suggestions(self):
        self.assertIsNone(fit_threshold([(0.9, False), (0.8, False), (float('-inf'), True)]))

    def test_duplicate_face_box_only_earns_one_hit(self):
        box = {'xywh': [4, 4, 32, 34]}
        m = match_faces([box, box], [box], 32, .40)
        self.assertEqual((m['tp'], m['fn'], len(m['fp'])), (1, [], 1))

    def test_small_face_does_not_inflate_primary_precision_or_recall(self):
        large = {'xywh': [0, 0, 30, 40]}
        small = {'xywh': [99, 99, 20, 20]}
        m = match_faces([small], [large, small], 32, .40)
        self.assertEqual((m['tp'], m['fn'], m['fp'], m['small_tp']), (0, [0], [], 1))
        self.assertEqual(iou(large['xywh'], small['xywh']), 0)

    def test_matching_recovers_more_faces_than_greedy_pairing(self):
        boxes = [{'xywh': [0, 0, 25, 40]}, {'xywh': [17, 0, 25, 40]}]
        ambiguous = {'xywh': [7, 0, 30, 40]}
        left_only = {'xywh': [0, 0, 20, 40]}
        m = match_faces([ambiguous, left_only], boxes, 32, .40)
        self.assertEqual(m['tp'], 2)


if __name__ == '__main__':
    unittest.main()
