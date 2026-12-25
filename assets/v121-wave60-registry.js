/* Exact frozen action keys/targets; original registry is never modified. */
window.TravelMateWave60Reference = [
  {
    "id": "40",
    "title": "אבטחה, פרטיות ונתונים",
    "owner": "security-center.js",
    "parent": "18",
    "actions": [
      {
        "key": "40-01",
        "label": "חזרה להגדרות",
        "target": "18",
        "action": null
      }
    ]
  },
  {
    "id": "41",
    "title": "לינה ופרטי הזמנה",
    "owner": "lodging-manager.js; actual route binding to confirm",
    "parent": "51",
    "actions": [
      {
        "key": "41-01",
        "label": "מסמכי ההזמנה",
        "target": "16",
        "action": null
      },
      {
        "key": "41-02",
        "label": "דרכי הגעה למלון — נדרש יעד",
        "target": null,
        "action": "hotel-directions-gap"
      },
      {
        "key": "41-03",
        "label": "הוצאה עבור הלינה",
        "target": "31",
        "action": null
      }
    ]
  },
  {
    "id": "42",
    "title": "תחבורה ומקטעי נסיעה",
    "owner": "TravelMateHistory.navigate(transport)",
    "parent": "51",
    "actions": [
      {
        "key": "42-01",
        "label": "הוספת הוצאת נסיעה",
        "target": "31",
        "action": null
      },
      {
        "key": "42-02",
        "label": "מסמכי הנסיעה",
        "target": "16",
        "action": null
      },
      {
        "key": "42-03",
        "label": "תוכנית יומית",
        "target": "07",
        "action": null
      }
    ]
  },
  {
    "id": "43",
    "title": "שיתוף טיול ומשתתפים",
    "owner": "TravelMateHistory.navigate(group)",
    "parent": "51",
    "actions": [
      {
        "key": "43-01",
        "label": "הזמנת משתתפים",
        "target": "57",
        "action": null
      },
      {
        "key": "43-02",
        "label": "שיחת הקבוצה",
        "target": "58",
        "action": null
      },
      {
        "key": "43-03",
        "label": "מסמכי הטיול",
        "target": "16",
        "action": null
      }
    ]
  },
  {
    "id": "44",
    "title": "לוח שנה פנימי",
    "owner": "existing calendar editor; NOT export",
    "parent": "07",
    "actions": [
      {
        "key": "44-01",
        "label": "עריכת אירוע",
        "target": "66",
        "action": null
      },
      {
        "key": "44-02",
        "label": "הוספת פעילות",
        "target": "27",
        "action": null
      },
      {
        "key": "44-03",
        "label": "ייצוא Google / ICS",
        "target": "45",
        "action": null
      }
    ]
  },
  {
    "id": "45",
    "title": "ייצוא ליומן Google / ICS",
    "owner": "calendar-export-ui.js Google/ICS",
    "parent": "44",
    "actions": [
      {
        "key": "45-01",
        "label": "Google Calendar — הדגמה ללא שליחה",
        "target": null,
        "action": "calendar-google"
      },
      {
        "key": "45-02",
        "label": "ICS — תצוגת דוגמה",
        "target": null,
        "action": "calendar-ics"
      },
      {
        "key": "45-03",
        "label": "חזרה ליומן",
        "target": "44",
        "action": null
      }
    ]
  },
  {
    "id": "46",
    "title": "זיכרונות ואלבום",
    "owner": "TravelMateHistory.navigate(memories)",
    "parent": "51",
    "actions": [
      {
        "key": "46-01",
        "label": "בחירת תמונות — עתידי",
        "target": "74",
        "action": null
      },
      {
        "key": "46-02",
        "label": "סיכום הטיול",
        "target": "47",
        "action": null
      },
      {
        "key": "46-03",
        "label": "הוספת זיכרון — מיפוי למימוש",
        "target": null,
        "action": "memory-gap"
      }
    ]
  },
  {
    "id": "47",
    "title": "סיכום טיול",
    "owner": "TravelMateHistory.navigate(summary)",
    "parent": "51",
    "actions": [
      {
        "key": "47-01",
        "label": "Replay מסלול הטיול",
        "target": "48",
        "action": null
      },
      {
        "key": "47-02",
        "label": "אנליטיקה",
        "target": "63",
        "action": null
      },
      {
        "key": "47-03",
        "label": "נתוני הליכה — עתידי",
        "target": "72",
        "action": null
      },
      {
        "key": "47-04",
        "label": "סיפור הטיול — עתידי",
        "target": "78",
        "action": null
      }
    ]
  },
  {
    "id": "48",
    "title": "Replay — מסלול הטיול",
    "owner": "trip-replay.js within summary",
    "parent": "47",
    "actions": [
      {
        "key": "48-01",
        "label": "סיכום הטיול",
        "target": "47",
        "action": null
      },
      {
        "key": "48-02",
        "label": "אנליטיקה",
        "target": "63",
        "action": null
      }
    ]
  },
  {
    "id": "49",
    "title": "מרכז התראות ועדכונים",
    "owner": "notifications existing owner; entry via bell",
    "parent": "06",
    "actions": [
      {
        "key": "49-01",
        "label": "פתיחת פעילות מההתראה",
        "target": "26",
        "action": null
      },
      {
        "key": "49-02",
        "label": "הגדרות התראות",
        "target": "18",
        "action": null
      }
    ]
  },
  {
    "id": "50",
    "title": "מצב לא מקוון וסנכרון",
    "owner": "offline/sync state; NOT a second data store",
    "parent": "18",
    "actions": [
      {
        "key": "50-01",
        "label": "חזרה להגדרות",
        "target": "18",
        "action": null
      }
    ]
  },
  {
    "id": "51",
    "title": "עוד — קיצורי כלים",
    "owner": "app-shell.js utilities owner",
    "parent": "06",
    "actions": [
      {
        "key": "51-01",
        "label": "תקציב והוצאות",
        "target": "15",
        "action": null
      },
      {
        "key": "51-02",
        "label": "מסמכים וכספת",
        "target": "16",
        "action": null
      },
      {
        "key": "51-03",
        "label": "לינה",
        "target": "41",
        "action": null
      },
      {
        "key": "51-04",
        "label": "תחבורה",
        "target": "42",
        "action": null
      },
      {
        "key": "51-05",
        "label": "שיתוף",
        "target": "43",
        "action": null
      },
      {
        "key": "51-06",
        "label": "לוח שנה פנימי",
        "target": "44",
        "action": null
      },
      {
        "key": "51-07",
        "label": "ייצוא ליומן",
        "target": "45",
        "action": null
      },
      {
        "key": "51-08",
        "label": "זיכרונות",
        "target": "46",
        "action": null
      },
      {
        "key": "51-09",
        "label": "סיכום",
        "target": "47",
        "action": null
      },
      {
        "key": "51-10",
        "label": "טיולי יום",
        "target": "54",
        "action": null
      },
      {
        "key": "51-11",
        "label": "פרופיל",
        "target": "17",
        "action": null
      },
      {
        "key": "51-12",
        "label": "הגדרות",
        "target": "18",
        "action": null
      },
      {
        "key": "51-13",
        "label": "עזרה ואודות",
        "target": "59",
        "action": null
      }
    ]
  },
  {
    "id": "52",
    "title": "מידע יעד וסקירת העיר",
    "owner": "destination information owner; selector to confirm",
    "parent": "08",
    "actions": [
      {
        "key": "52-01",
        "label": "מקומות ביעד",
        "target": "08",
        "action": null
      },
      {
        "key": "52-02",
        "label": "טיולי יום",
        "target": "54",
        "action": null
      }
    ]
  },
  {
    "id": "53",
    "title": "מסלול והגעה למקום",
    "owner": "place-directions.js",
    "parent": "11",
    "actions": [
      {
        "key": "53-01",
        "label": "מפה מלאה",
        "target": "10",
        "action": null
      },
      {
        "key": "53-02",
        "label": "חזרה לפרטי המקום",
        "target": "11",
        "action": null
      }
    ]
  },
  {
    "id": "54",
    "title": "טיולי יום ואטרקציות",
    "owner": "TravelMateHistory.navigate(getaways)",
    "parent": "51",
    "actions": [
      {
        "key": "54-01",
        "label": "פרטי מקום",
        "target": "11",
        "action": null
      },
      {
        "key": "54-02",
        "label": "הוספה לתוכנית",
        "target": "65",
        "action": null
      }
    ]
  },
  {
    "id": "55",
    "title": "זמן פנוי / הצעת פעילות",
    "owner": "free-time-finder.js",
    "parent": "07",
    "actions": [
      {
        "key": "55-01",
        "label": "הצעת מקום",
        "target": "11",
        "action": null
      },
      {
        "key": "55-02",
        "label": "תוכנית יומית",
        "target": "07",
        "action": null
      },
      {
        "key": "55-03",
        "label": "העדפות רגעיות",
        "target": "60",
        "action": null
      }
    ]
  },
  {
    "id": "56",
    "title": "מקומות קרובים — חיפוש לפי אזור",
    "owner": "nearby.js with caller context; app-shell.js home vs trip owner",
    "parent": "08",
    "actions": [
      {
        "key": "56-01",
        "label": "קטגוריות ורדיוס",
        "target": "13",
        "action": null
      },
      {
        "key": "56-02",
        "label": "בקשת מיקום",
        "target": "09",
        "action": null
      },
      {
        "key": "56-03",
        "label": "מפה",
        "target": "10",
        "action": null
      },
      {
        "key": "56-04",
        "label": "פרטי תוצאה",
        "target": "11",
        "action": null
      },
      {
        "key": "56-05",
        "label": "שמורים",
        "target": "12",
        "action": null
      }
    ]
  },
  {
    "id": "57",
    "title": "הזמנה ושיתוף קישור",
    "owner": "collaboration.js invitation owner",
    "parent": "43",
    "actions": [
      {
        "key": "57-01",
        "label": "יצירת הזמנה — הדגמה",
        "target": null,
        "action": "invite-demo"
      },
      {
        "key": "57-02",
        "label": "חזרה למשתתפים",
        "target": "43",
        "action": null
      }
    ]
  },
  {
    "id": "58",
    "title": "שיחות קבוצה",
    "owner": "group chat / place-sharing owner",
    "parent": "43",
    "actions": [
      {
        "key": "58-01",
        "label": "שיתוף מיקום חד־פעמי",
        "target": null,
        "action": "share-location"
      },
      {
        "key": "58-02",
        "label": "שיתוף פעילות",
        "target": null,
        "action": "share-plan"
      },
      {
        "key": "58-03",
        "label": "שיתוף מקום שמור",
        "target": null,
        "action": "share-saved"
      },
      {
        "key": "58-04",
        "label": "משתתפי הטיול",
        "target": "43",
        "action": null
      }
    ]
  },
  {
    "id": "59",
    "title": "אודות, עזרה וגרסה",
    "owner": "about.js existing owner",
    "parent": "18",
    "actions": [
      {
        "key": "59-01",
        "label": "חזרה להגדרות",
        "target": "18",
        "action": null
      }
    ]
  }
];
