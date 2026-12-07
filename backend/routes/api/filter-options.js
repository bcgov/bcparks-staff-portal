import { Router } from "express";
import {
  AccessGroup,
  DateType,
  FeatureType,
  ManagementArea,
  Section,
  ParkAreaType,
} from "../../models/index.js";
import asyncHandler from "express-async-handler";
import * as DATE_TYPE from "../../constants/dateType.js";

const router = Router();

router.get(
  "/",
  asyncHandler(async (req, res) => {
    // Run all queries concurrently
    const [
      sections,
      managementAreas,
      dateTypes,
      featureTypes,
      accessGroups,
      parkAreaTypes,
    ] = await Promise.all([
      Section.findAll({
        attributes: ["id", "sectionNumber", "name"],
        order: [["name", "ASC"]],
        raw: true,
      }),
      ManagementArea.findAll({
        attributes: ["id", "managementAreaNumber", "name"],
        order: [["name", "ASC"]],
        raw: true,
      }),
      DateType.findAll({
        attributes: ["id", "dateTypeNumber", "name"],
        order: [["dateTypeNumber", "ASC"]],
        raw: true,
      }),
      FeatureType.findAll({
        attributes: ["id", "featureTypeNumber", "rank", "name"],
        order: [["name", "ASC"]],
        raw: true,
      }),
      AccessGroup.findAll({
        attributes: ["id", "name"],
        order: [["name", "ASC"]],
        raw: true,
      }),
      ParkAreaType.findAll({
        attributes: ["id", "parkAreaTypeNumber", "rank", "name"],
        order: [["name", "ASC"]],
        raw: true,
      }),
    ]);

    const groupedDateTypes = [
      {
        label: "Park",
        options: dateTypes.filter((dt) =>
          [
            DATE_TYPE.PARK_GATE_OPEN,
            DATE_TYPE.TIER_1,
            DATE_TYPE.TIER_2,
            DATE_TYPE.WINTER_FEE,
          ].includes(dt.dateTypeNumber),
        ),
      },
      {
        label: "Facility",
        options: dateTypes.filter((dt) =>
          [
            DATE_TYPE.OPERATION,
            DATE_TYPE.RESERVATION,
            DATE_TYPE.BACKCOUNTRY_REGISTRATION,
          ].includes(dt.dateTypeNumber),
        ),
      },
    ];

    // Combine the results into a single object
    const filterOptions = {
      sections,
      managementAreas,
      dateTypes: groupedDateTypes,
      featureTypes,
      accessGroups,
      parkAreaTypes,
    };

    if (!filterOptions) {
      const error = new Error("No filter options found");

      error.status = 404;
      throw error;
    }

    res.json(filterOptions);
  }),
);

export default router;
