# Literature review: destination prediction, ETA / landing time, and neural trajectory prediction

Written 2026-12-13 for the Flight Timer destination model (see `wip/model/DATA.md`: about 188k snapshots, 450 destination classes, split by aircraft).

How to read this file:
- 34 entries in 4 groups: A = destination prediction from a partial trajectory (aircraft, ships, cars); B = ETA and landing time; C = neural trajectory prediction; D = route and destination context.
- Each entry gives the citation, one link that was opened and read, then the data, features, model, the reported accuracy (metric and numbers as the paper reports them), and a takeaway for a first model.
- "(abstract only)" means only the abstract or a record page could be read. Those entries carry no detail beyond the abstract.
- "Split" is listed when the paper states it, because the split decides whether a score is believable.
- Numbers were extracted from the open full text (arXiv, MDPI, open-access PDFs) with a summarizing fetch tool. Before you quote a number in your own write-up, check it against the paper's table.
- Remarks in *italics* after "Note:" are my own checks, not the authors' claims.

---

## A. Destination prediction from a partial trajectory

### A1. Jourdan et al. 2021: flight destinations of corporate and state aircraft (closest match to this project)
- **Citation:** Marc Jourdan, Karolis Martinkus, David Roschewitz, Martin Strohmeier. "I Know Where You Are Going: Predicting Flight Destinations of Corporate and State Aircraft." *Engineering Proceedings* 13(1):1, 9th OpenSky Symposium, 2021. DOI 10.3390/engproc2021013001.
- **Link:** https://mdpi.com/2673-4591/13/1/1 (open access)
- **Data:** OpenSky ADS-B for calendar year 2018, Europe and North America. 729,695 flights after cleaning (1,504,931 before) by business, military and government aircraft. Airports come from OurAirports. There was no ground truth, so labels were derived from altitude and vertical-rate thresholds (5,000 m, 1,500 m, ±4 m/s). This is the same idea as the landing detector in this project.
- **Features:** position, barometric altitude, horizontal and vertical speed, acceleration, heading, time (day and minute of day), several state vectors per flight, time and distance since departure, projected future positions from heading and speed, aircraft type and category, and departure airport. The authors report that the most important features come straight from the transponder.
- **Model:** Random Forest with balanced class weights. Destinations were grouped into clusters by weighted K-means (150 clusters in the main runs).
- **Accuracy (as reported):** weighted F1. "Within the first 3 h, our model retains an F1 Score above 0.5." The abstract says the landing area can be predicted "up to 2 h in advance." Most results are in figures, in 5-minute buckets of time before landing. Performance falls roughly linearly as the cluster count goes from 10 to 750. *Note: no train/test split is described.*
- **Takeaway:** a tree ensemble on raw state-vector features plus aircraft type and origin is a credible first model. Grouping destinations into clusters (for example metro areas) and scoring by time-to-landing bucket are both standard. The missing split description is a warning: always state yours.

### A2. de Brébisson et al. 2015: taxi destination prediction (ECML/PKDD 2015 challenge winner)
- **Citation:** Alexandre de Brébisson, Étienne Simon, Alex Auvolat, Pascal Vincent, Yoshua Bengio. "Artificial Neural Networks Applied to Taxi Destination Prediction." ECML/PKDD 2015 Discovery Challenge (Kaggle), arXiv:1508.00021, 2015.
- **Link:** https://arxiv.org/pdf/1508.00021
- **Data:** Porto, 442 taxis, 1 July 2013 to 30 June 2014. About 1.7 M trips with GPS every 15 s; 83,480,696 possible prefixes. The Kaggle test set has 320 partial trips.
- **Features:** the first 5 and last 5 GPS points of the prefix, plus learned embeddings (size 10) for client ID, taxi ID, stand ID, quarter-hour of day, day of week and week of year.
- **Model:** an MLP with one hidden layer of 500 ReLU units. The output is a softmax over 3,392 mean-shift cluster centres, and the prediction is the probability-weighted average of the centres. Also tried: LSTM, bidirectional RNN and a memory network.
- **Accuracy (mean Haversine distance; the table gives no unit):** winning MLP 2.81 (custom test), 2.39 (Kaggle public), 1.87 (Kaggle private; the submitted run scored 2.03). The bidirectional RNN with window scored 2.60 / 3.15 / 2.06. First of 381 teams. The authors say the clusters and the embeddings both helped substantially.
- **Takeaway:** "classify over known destinations, then report the distance error" works better than regressing lat/lon directly. For this project the candidates are the 450 airports, so the softmax is the classifier. A probability-weighted location gives the nautical-mile error metric that DATA.md asks for. Categorical embeddings for airline and type are the analogue of their taxi and stand IDs.

### A3. Roșca et al. 2018: vessel destinations by nearest-neighbour search on training routes (DEBS 2018)
- **Citation:** Valentin Roșca, Emanuel Onica, Paul Diac, Ciprian Amariei. "Predicting Destinations by Nearest Neighbor Search on Training Vessel Routes." DEBS '18 (12th ACM Int. Conf. on Distributed and Event-based Systems) Grand Challenge, 2018. arXiv:1810.00096.
- **Link:** https://arxiv.org/pdf/1810.00096
- **Data:** the DEBS 2018 Grand Challenge AIS data (Marine Traffic): training routes with known arrival port and time. The paper does not state the size.
- **Features:** lat/lon mapped to 3-D Earth-centred Cartesian coordinates, plus sine and cosine of bearing. The similarity function also weighs course, heading, speed and distance from departure.
- **Model:** one Ball Tree per arrival port over training-route points. A query takes the best-matching nearest point across ports. ETA = the matched point's remaining route time. A "longest predicted segment" step smooths changes between consecutive predictions.
- **Accuracy:** "best scores obtained on the testing platform": 0.8249 average earliness rate (destination query) and 181.866 mean error in minutes (ETA query).
- **Takeaway:** a k-nearest-neighbour baseline over past tracks ("which recorded flight did this point lie on, and where did it land?") is quick to build and hard to beat when routes repeat. The 3-D unit-vector coordinates and sin/cos of heading are the right encoding for your lat/lon and track columns.

### A4. Bodunov et al. 2018: real-time destination and ETA for maritime traffic (DEBS 2018)
- **Citation:** Oleh Bodunov, Florian Schmidt, André Martin, Andrey Brito, Christof Fetzer. "Grand Challenge: Real-time Destination and ETA Prediction for Maritime Traffic." DEBS '18, 2018. arXiv:1810.05567.
- **Link:** https://arxiv.org/pdf/1810.05567v1.pdf
- **Data:** about 300,000 records from over 300 ships in the Mediterranean, a few months of 2015. Split 70% train / 30% test+validation, **grouped by trip** so the same ships do not appear in both.
- **Features:** destination model: ship type, speed, lon, lat, course, heading, departure port name, reported draught.
- **Model:** destination: a hard-voting ensemble of RF, GBDT, XGBoost and Extra Trees. ETA: an MLP (200-200, LeakyReLU, dropout 0.2).
- **Accuracy:** "97% for the port destination classification problem and 90% (in mins) for the ETA prediction". Random Forest alone reached 97%.
- **Takeaway:** the departure port is a very strong feature when routes are fixed, as in your `origin` column (filled for about 28% of rows). *Note: the 97% is row-level accuracy on a small, repetitive data set. Do not expect numbers like this with 450 airports.*

### A5. Krumm & Horvitz 2006: Predestination
- **Citation:** John Krumm, Eric Horvitz. "Predestination: Inferring Destinations from Partial Trajectories." UbiComp 2006 (8th Int. Conf. on Ubiquitous Computing), 2006.
- **Link:** https://www.erichorvitz.com/predestination.pdf
- **Data:** GPS drives from 169 subjects, 7,335 trips; 3,667 held-out trips tested with leave-one-out.
- **Features and priors:** a land-cover prior over a 40×40 grid of 1 km cells, personal destination history (closed-world and open-world), a "driving efficiency" likelihood (is the trip so far efficient toward this candidate?), and a trip-time likelihood from a national travel survey.
- **Model:** naive-Bayes posterior over 1,600 grid cells.
- **Accuracy:** "a median error of two kilometers at the trip's halfway point" (complete model); the open-world model "has an error of three kilometers at the same point."
- **Takeaway:** a transparent Bayesian baseline. Score each candidate airport as prior × likelihood. The prior is the airline's route or hub share from `airlines.csv`. The likelihood is how well the current track and descent point at the candidate, as in their driving-efficiency term. Explainable, and a sound benchmark for any neural network.

### A6. Yang, Wu & Wang 2021: can we trust the AIS destination field?
- **Citation:** Dong Yang, Lingxiao Wu, Shuaian Wang. "Can we trust the AIS destination port information for bulk ships? Implications for shipping policy and practice." *Transportation Research Part E* 149:102308, 2021. DOI 10.1016/j.tre.2021.102308.
- **Link:** https://ira.lib.polyu.edu.hk/bitstream/10397/90710/2/Yang_Trust_AIS_Destination.pdf
- **Data:** global satellite AIS for 2017 (about 1 TB), Capesize and Panamax bulk ships. Final sample 9,456 records from 2,683 ships; split 80/20.
- **Features:** 11 variables, including route shares, operator, deadweight, historical accuracy of reports, distance, speed and laden/ballast.
- **Model:** a logit (discrete-choice) model.
- **Accuracy:** "the overall accuracy rate of our model in prediction reaches 84.1%". Wrong reports detected at 72.5% (531 of 732).
- **Takeaway:** self-reported or looked-up destinations are noisy. Your `adsbdb` callsign-to-route lookups are the aviation analogue. Use them as a feature (a prior), never as the label. Your labels come from observed landings, which is the right choice.

---

## B. Estimated time of arrival (ETA) and landing time

### B1. Ayhan, Costas & Samet 2018: ETA for commercial flights (KDD 2018)
- **Citation:** Samet Ayhan, Pablo Costas, Hanan Samet. "Predicting Estimated Time of Arrival for Commercial Flights." KDD '18, pp. 33–42, 2018. DOI 10.1145/3219819.3219874 (as printed on the paper).
- **Link:** https://www.cs.umd.edu/users/hjs/pubs/sigkdd18-header.pdf
- **Data:** ENAIRE radar tracks of all Spanish domestic commercial flights, January–November 2016: 119,563 trajectories and about 80.8 M points, downsampled from 5 s to 60 s. Plus NOAA GFS weather, EUROCONTROL airport records (1,252,571) and sector counts. Ten major routes (mostly from LEBL and LEMD).
- **Features:** airline, flight number, aircraft type; spatial and temporal features; atmospheric and ground weather along the route (condensed by DTW time-series clustering); airport and sector congestion rates.
- **Model:** linear models, CART, SVR, KNN, AdaBoost, gradient boosting, Random Forest, Extra Trees, an LSTM, and a historical-average baseline. Split chronologically per route: first 80% model, last 20% validation.
- **Accuracy:** predicts ETA "within 4 minutes of RMSE on average regardless of the flight length." Boosting (AdaBoost, gradient boosting) beat bagging and the LSTM. Better median than EUROCONTROL's ETA on 8 of 10 routes, with smaller spread.
- **Takeaway:** on tabular flight features, gradient boosting is a very strong baseline and beat an LSTM here. Build a boosted tree (LightGBM/XGBoost) before any network.

### B2. Silvestre et al. 2021: deep networks for ETA into Madrid (OpenSky Symposium)
- **Citation:** Jorge Silvestre, Miguel de Santiago, Anibal Bregon, Miguel A. Martínez-Prieto, Pedro C. Álvarez-Esteban. "On the Use of Deep Neural Networks to Improve Flights Estimated Time of Arrival Predictions." *Engineering Proceedings* 13(1):3, 9th OpenSky Symposium, 2021. DOI 10.3390/engproc2021013003.
- **Link:** https://mdpi.com/2673-4591/13/1/3 (open access)
- **Data:** OpenSky plus EUROCONTROL flight plans, arrivals at LEMD, 8–28 January 2020: 9,190 flights; last two hours of each flight only. Split 72/8/20, stratified by day of week and time of day.
- **Features:** lat, lon, altitude, Haversine distance to LEMD, day of week, holiday flag, time-of-day period. Target: remaining time to arrival in seconds.
- **Model:** vanilla LSTM (sequence length 10–50), stacked LSTM, LSTM encoder-decoder; GBM baseline on single state vectors.
- **Accuracy:** best vanilla LSTM (sequence 50) "a MAE of 3.33 min and a RMSE of 5.42 min on the test set". MAE 5.67 min at 90 min before arrival and 2.13 min at 15 min before. GBM baseline MAE 264.59 s vs LSTM 200.06 s. *Note: the conclusion's 126.55 s at 15 min does not match Table 2's 128.16 s for that model.*
- **Takeaway:** reporting error by time-to-landing bucket is the norm, and error roughly triples from 15 to 90 minutes out. Your `t_to_land_min` lets you report the same slices.

### B3. Silvestre et al. 2024: deep learning for in-flight ETA (journal version)
- **Citation:** Jorge Silvestre, Miguel A. Martínez-Prieto, Anibal Bregon, Pedro C. Álvarez-Esteban. "A deep learning-based approach for predicting in-flight estimated time of arrival." *The Journal of Supercomputing* 80(12):17212–17246, 2024. DOI 10.1007/s11227-024-06060-6. CC BY 4.0.
- **Link:** https://link.springer.com/article/10.1007/s11227-024-06060-6
- **Data:** OpenSky state vectors, EUROCONTROL flight plans and TAF weather; arrivals at LEMD from 40 origins, January–September 2022: 20,560 trajectories, about 19.6 M state vectors. Holding patterns (1.61%) removed. Split about 72.25/12.75/15 **by trajectory**, stratified by month and route. A separate October 2022 set tests generalization.
- **Features:** 3-D position, speeds, track, airline (from callsign), distance to LEMD, departure delay, day of week, time-of-day period, origin, TAF weather.
- **Model:** a single-layer LSTM; one global model for all routes.
- **Accuracy:** "a mean absolute error (MAE) of 2.65 min" and "a root-mean-squared error (RMSE) of 4.30 min" (abstract). GBM 220.45 s vs LSTM 159.24 s. On the next month (October) the MAE was 25.7% higher. *Note: the paper's summary figures are slightly inconsistent (2.5/4.25 in the conclusion, 2.65/4.29 in the discussion).*
- **Takeaway:** a model tested on a later month loses about a quarter of its accuracy. Your recordings cover three days, so expect the same drift when the app runs live.

### B4. Dhief et al. 2020: landing time in the extended TMA at Singapore (abstract only)
- **Citation:** I. Dhief, Z. Wang, M. Liang, S. Alam, M. Schultz, D. Delahaye. "Predicting aircraft landing time in extended-TMA using machine learning methods." ICRAT 2020 (9th Int. Conf. for Research in Air Transportation), pp. 1–8, 2020.
- **Link:** https://digital.library.adelaide.edu.au/items/598df15c-ee25-4e2f-affe-40de4b7f6731/full (record page; the HAL full text refused automated access)
- **Data:** Singapore Changi, 100 NM extended TMA.
- **Features:** four groups found to matter: control intent, surface wind, aircraft position, seasonality.
- **Model:** several ML regressors. Extra-Trees was best on RMSE and MAE.
- **Accuracy:** the abstract says the models outperform the current operational system. No numbers were read (abstract only).
- **Takeaway:** for landing time, controller intent (runway in use, sequencing) and wind matter, not just position.

### B5. Huang et al. 2024: landing time from trajectory images (Changi)
- **Citation:** Liping Huang, Sheng Zhang, Yicheng Zhang, Yi Zhang, Yifang Yin. "Aircraft Landing Time Prediction with Deep Learning on Trajectory Images." arXiv:2401.01083, 2024.
- **Link:** https://arxiv.org/html/2401.01083v1
- **Data:** WSSS ADS-B, 1–30 November 2022, 50 NM circle, 8,396 aircraft; METAR; RECAT-EU category. Random split 70/15/15.
- **Features:** images of the target track (red) over all other arrivals (blue); runway usage, weather, peak-hour and weekday flags; holding status of the aircraft ahead.
- **Model:** MobileNetV2 image features, an EfficientNet-B0 holding classifier, and MLPs; L1 loss.
- **Accuracy (τ = 60 s, δ = 10 min):** MAE 43.96 vs 82.23 for the baseline without the holding module; RMSE 71.91 vs 115.91; MAPE 0.0390 vs 0.0738; errors under 60 s: 79.40% vs 51.07%. *Note: the proposed model does not win in every setting (at δ = 20 min its MAE was 94.36 vs 88.11).*
- **Takeaway:** surrounding traffic (queues, holding) drives landing time near the airport. *Note: the random split is not described as grouped by flight, so the scores may be optimistic.*

### B6. Huang et al. 2025: real-time ETA with a feature-tokenization transformer (Changi)
- **Citation:** Liping Huang, Yicheng Zhang, Yifang Yin, Sheng Zhang, Yi Zhang. "Efficient Real-Time Aircraft ETA Prediction via Feature Tokenization Transformer." arXiv:2508.09144, 2025.
- **Link:** https://arxiv.org/pdf/2508.09144
- **Data:** WSSS ADS-B, 1–31 October 2022, 10–300 NM from the airport, 8,300 aircraft, 1 Hz; METAR; wake category. Split by days: 23 train, 4 validation, 4 test.
- **Features:** lat, lon, ground speed, angle, day, hour, wake category, visibility, sky cover, wind; runway direction (categorical).
- **Model:** FT-Transformer (2 blocks, 8 heads), L1 loss.
- **Accuracy (test):** FTT (d=256) MAE 104.60, RMSE 104, MAPE 0.066; XGBoost 112.22 / 113 / 0.074. *Note: the paper's "7.1%" MAE gain does not match its table (about 6.8%).*
- **Takeaway:** on tabular snapshot features a transformer beat XGBoost by only about 7%. Your row format (one snapshot, 5-minute history columns) is tabular, so gradient boosting is the bar to beat.

### B7. Dalmau, Trzmiel & Kirby 2023/2025: PETA, combining ML models for ETA (EUROCONTROL)
- **Citation:** Ramon Dalmau, Aymeric Trzmiel, Stephen Kirby. "Combining Machine Learning Models to Improve Estimated Time of Arrival Predictions." *European Journal of Transport and Infrastructure Research* 25(1), 2025. DOI 10.59490/ejtir.2025.25.1.7488. Conference version: "PETA: Combining Machine Learning Models to Improve Estimated Time of Arrival Predictions," SESAR Innovation Days 2023, paper 53.
- **Links:** https://journals.open.tudelft.nl/ejtir/article/view/7488 and https://www.sesarju.eu/sites/default/files/documents/sid/2023/Papers/SIDs_2023_paper_53%20final.pdf
- **Data:** EUROCONTROL ETFMS flight data messages and METAR/TAF. Train January 2022 to February 2023; evaluate March–June 2023 on intra-ECAC flights (time-separated).
- **Features:** turnaround time, airports, operator, calendar, ATFM regulation parameters, departure delay, destination weather.
- **Model:** three LightGBM models (reactionary delay, ATFM delay, airborne time) chained per aircraft registration.
- **Accuracy (MAE, minutes, ETFMS baseline → proposed):** airborne time 5.0 → 3.4; reactionary delay 10.3 → 6.6; ATFM delay 15.2 → 9.7. Overall, PETA was better in "roughly two thirds" of predictions (mean gain 14 min, median 7 min when better; mean loss 7 min, median 4 min when worse).
- **Takeaway:** the operational benchmark is a flight-plan-based ETA, and LightGBM on a few well-chosen features beats it. Split by time, as they did.

### B8. Zhu & Li 2021: flight time prediction for fuel loading
- **Citation:** Xinting Zhu, Lishuai Li. "Flight Time Prediction for Fuel Loading Decisions with a Deep Learning Approach." *Transportation Research Part C* 128:103179, 2021. arXiv:2005.05684.
- **Link:** https://arxiv.org/pdf/2005.05684
- **Data:** a Hong Kong airline, 2017: 39,067 flights, 41 OD pairs; ADS-B network delay states for 53 airports; METAR. Split 3:1:1.
- **Features:** network delay states (OD, origin and destination averages over the past 24 h), weather, schedule, aircraft type, and the flight-planning system's (FPS) planned flight time.
- **Model:** SWRNN (spatial weighted layer, stacked LSTM, MLP).
- **Accuracy (test, RMSE / MAE in minutes):** all flights: FPS 9.68 / 7.11 vs SWRNN 7.55 / 5.63. Normal flights: FPS 8.47 / 6.50 vs 6.90 / 5.31. Outlier flights: FPS 26.56 / 24.20 vs 17.82 / 14.50.
- **Takeaway:** the airline's flight plan is already accurate for normal flights. ML gains come mostly on unusual days. A schedule- or route-based prior is a strong baseline.

### B9. Glina, Jordan & Ishutkina 2012: quantile regression forests for landing times at DFW
- **Citation:** Yan Glina, Richard Jordan, Mariya Ishutkina. "A Tree-Based Ensemble Method for the Prediction and Uncertainty Quantification of Aircraft Landing Times." 92nd American Meteorological Society Annual Meeting, 2012 (MIT Lincoln Laboratory).
- **Link:** https://studio.m-anage.com/ams/92Annual/webprogram/Manuscript/Paper201872/2012-01-22_AMS%20Conf_Glina_Proceedings.pdf
- **Data:** DFW south flow, 5 days in 2011, 4,011 cases (ASDI tracks, ASDE-X wheels-on times, ASPM). Random split 67/33.
- **Features:** distance to airport, lat/lon, heading, altitude, speed, time of day, VMC/IMC flag, runway availability.
- **Model:** quantile regression forest (median plus 5–95% interval).
- **Accuracy:** MAE of time-to-wheels-on falls from 75.4 s far out to 18.6 s close in. Values are per distance in a figure that could not be read cleanly. The authors call the accuracy comparable to NASA's TMA but give no numbers for it.
- **Takeaway:** a quantile forest gives prediction intervals almost for free, which suits a study timer ("lands in 25–32 min").

### B10. Wesely et al. 2021: ML correction of mediated FAA landing predictions (NASA ATD-2)
- **Citation:** Dan Wesely, Andrew Churchill, John Slough, William J. Coupe. "A Machine Learning Approach to Predict Aircraft Landing Times using Mediated Predictions from Existing Systems." AIAA Aviation Forum 2021 (presentation; NASA NTRS 20210017655).
- **Links:** https://ntrs.nasa.gov/citations/20210017655 and https://ntrs.nasa.gov/api/citations/20210017655/downloads/20210017655_Wesely_Aviation2021_Presentation.pdf
- **Data:** TFMS and TBFM predictions for six airports (DFW, DAL, IAH, CLT, EWR, JFK); five months per the abstract.
- **Features:** the mediated landing prediction, timestamps (first surveillance, take-off, push-back, scheduled times), arrival stream, meter fix, runway, carrier, aircraft class.
- **Model:** one XGBoost model per airport with Huber loss. It predicts the error of the mediated physics-based ETA.
- **Accuracy:** charts only. The slides report "% within 30 s" and median absolute percentage error, and say "Results generally favored ML". Pairs of baseline and ML values could not be read reliably.
- **Takeaway:** predict the residual of a good physics or schedule estimate rather than the time from scratch. For WHEN, start from distance-to-airport divided by ground speed and let the model learn the correction.

### B11. Wells et al. 2023: ETA at DFW with Random Forest (abstract only)
- **Citation:** James Z. Wells, Tejas G. Puranik, Krishna M. Kalyanam, Manish Kumar. "Prediction of Aircraft Estimated Time of Arrival Using A Supervised Learning Approach." 3rd Modeling, Estimation, and Control Conference (MECC), 2023 (NASA NTRS 20230010340).
- **Link:** https://ntrs.nasa.gov/citations/20230010340
- **Data:** tracks, weather and flight plans for DFW arrivals; prediction made at 200 miles out.
- **Model:** Random Forest regression.
- **Accuracy (abstract):** within ±5 minutes for 90% of test flights; MAE 145 s.
- **Takeaway:** "% within ±N minutes" is a clear, user-facing metric for the timer.

### B12. Pang, Zhao, Hu & Liu 2023: ML-enhanced landing scheduling (ETA distributions)
- **Citation:** Yutian Pang, Peng Zhao, Jueming Hu, Yongming Liu. "Machine Learning-Enhanced Aircraft Landing Scheduling under Uncertainties." arXiv:2311.16030, 2023 (accepted to *Transportation Research Part C* per the preprint; volume not verified).
- **Link:** https://arxiv.org/pdf/2311.16030v1.pdf
- **Data:** FAA Sherlock tracks and events, Atlanta ARTCC, August 2019, 28,181 arrivals; hourly weather near KATL.
- **Features:** aircraft type, position, altitude, distance to destination, hour, ground speed; airspace events (counts of aircraft, loops, reroutes, go-arounds in ±10/30/60 min); weather.
- **Model:** gradient boosting with quantile regression, separate models by congestion stage.
- **Accuracy (test, seconds):** base predictor RMSE 118.147 / MAE 42.139; with events and weather 83.022 / 36.739; conditioned with events and weather 78.181 / 35.690.
- **Takeaway:** traffic-context features (how busy the destination is) cut ETA error more than weather alone. Count nearby arrivals per airport in your sweeps.

### B13. Förster & Fricke 2024: probabilistic ETA and out-of-sample issues (ICRAT 2024)
- **Citation:** Stanley Förster, Hartmut Fricke. "Probabilistic Prediction of Estimated Time of Arrival: Identifying Sources of Variance and Out-of-Sample Issues." ICRAT 2024, Singapore, 2024.
- **Link:** https://fis.tu-dresden.de/portal/files/50632989/forster_2024_probabilistic_prediction_of_estimated_time_of_arrival_-_identifying_sources_of.pdf
- **Data:** NASA Sherlock tracks, Phoenix TRACON arrivals to KPHX; METAR. **Temporal split with a 2-day purge gap**: train 1–16 August 2022, validation 17–19 August, test 22–28 August; out-of-sample (OOS) set 1–7 December 2022.
- **Features:** cyclic day-of-week and hour, METAR age, x, y, altitude, velocity components, wind, temperature, pressure, weight class, performance category.
- **Model:** QRF, mixture density network (MDN), Bayes-by-backprop BNN, MC dropout. MDN chosen.
- **Accuracy (CRPS, lower is better; validation / test):** MDN 18.21 / 16.29; QRF 18.81 / 16.59; BNN 24.05 / 21.86; MCDN 19.83 / 17.38. On the December OOS set: "massive underestimation of uncertainty."
- **Takeaway:** the best guide to honest splitting in this list. Split by time with a gap, and expect intervals learned in one season to be too narrow in another. Altitude and speed explained most of the predictive variance; weather explained little.

### B14. Kim, Yoon & Lee 2025: probabilistic multi-agent landing time (Incheon)
- **Citation:** Kyungmin Kim, Seokbin Yoon, Keumjin Lee. "Probabilistic Multi-Agent Aircraft Landing Time Prediction." arXiv:2512.08281, 2025.
- **Link:** https://arxiv.org/html/2512.08281v1
- **Data:** FlightRadar24 ADS-B, Incheon arrivals inside 70 NM, January–May 2023, 6 s resampling; split 8:1:1; 2-minute sliding windows with a 6 s stride.
- **Features:** lat, lon, altitude per aircraft; wake category embedding.
- **Model:** MAIFormer-based encoder with a Gaussian output head (mean and sd).
- **Accuracy (seconds):** proposed MAE 6.1930, RMSE 13.6222; XGBoost 47.3400 / 79.1585; LightGBM 52.2252 / 90.7424; linear 89.3567 / 134.3387.
- **Takeaway:** *Note: a 6 s MAE for landing time from 70 NM out is implausibly low. The paper does not say whether its 8:1:1 split keeps overlapping windows of one flight apart. This is the leakage pattern your by-aircraft split avoids. Treat such numbers with suspicion.*

### B15. Basturk & Cetek 2021: ETA with RF and DNN (abstract only)
- **Citation:** O. Basturk, C. Cetek. "Prediction of aircraft estimated time of arrival using machine learning methods." *The Aeronautical Journal* 125(1289):1245–1259, 2021. DOI 10.1017/aer.2021.13.
- **Link:** https://cambridge.org/core/journals/aeronautical-journal/article/prediction-of-aircraft-estimated-time-of-arrival-using-machine-learning-methods/FCD1AC0E76CFA8A51900C78E65124397
- **Data / features:** flight information, trajectory and weather data merged into a relational database (abstract only).
- **Model:** Random Forest and a deep neural network.
- **Accuracy (abstract):** MAE "less than 6min after departure" and "less than 3min after terminal manoeuvring area (TMA) entrance."
- **Takeaway:** the same pattern as B2: error shrinks sharply once the aircraft is in the terminal area.

---

## C. Aircraft trajectory prediction with neural networks

### C1. Liu & Hansen 2018: deep generative convolutional recurrent network
- **Citation:** Yulin Liu, Mark Hansen. "Predicting Aircraft Trajectories: A Deep Generative Convolutional Recurrent Neural Networks Approach." arXiv:1812.11670, 2018.
- **Link:** https://arxiv.org/pdf/1812.11670
- **Data:** FAA TFMS tracks and flight plans, IAH→BOS, 2013: 1,679 flights; NAM wind and temperature forecasts; NCWF convective weather. Split 80/20 (1,342 / 337 flights).
- **Features:** flight plan (encoder input), "feature cubes" of wind, temperature and convection around each track point.
- **Model:** LSTM encoder-decoder with convolutional layers; Gaussian mixture output; beam search, Kalman filtering and smoothing at inference.
- **Accuracy:** point-wise mean absolute horizontal error 49.60 nmi; vertical 2835.07 ft. No baseline reported.
- **Takeaway:** an early, widely cited sequence-to-sequence design. Without a baseline the numbers are hard to judge. Always include one.

### C2. Pang, Zhao, Yan & Liu 2021: Bayesian deep learning with weather uncertainty
- **Citation:** Yutian Pang, Xinyu Zhao, Hao Yan, Yongming Liu. "Data-driven trajectory prediction with weather uncertainties: A Bayesian deep learning approach." *Transportation Research Part C* 130:103326, 2021. DOI 10.1016/j.trc.2021.103326.
- **Link:** https://hyan46.github.io/publication/pang-data-2021/pang-data-2021.pdf
- **Data:** Sherlock IFF tracks and flight plans in 5 en-route centres (ZID, ZTL, ZNY, ZDC, ZOB) on 24 June 2019 (convective day); CIWS EchoTop weather. Split 80/20.
- **Model:** Conv3D weather encoder + LSTM + dense layers; variational-inference BNN vs MC dropout vs deterministic.
- **Accuracy:** reported as % of flights whose deviation from the flight plan is reduced, e.g. ZID deterministic 84.6 (with weather) vs 46.6 (without); VI-BNN ZID 79.0 vs 22.5.
- **Takeaway:** weather matters most on convective days. On a few winter nights it is a second-order feature for you.

### C3. Shafienya & Regan 2021: hybrid CNN-GRU / 3D-CNN at Atlanta
- **Citation:** Hesam Shafienya, Amelia C. Regan. "4D flight trajectory prediction using a hybrid Deep Learning prediction method based on ADS-B technology: a case study of Hartsfield–Jackson Atlanta International Airport (ATL)." arXiv:2110.07774, 2021.
- **Link:** https://www.arxiv.org/pdf/2110.07774
- **Data:** OpenSky ADS-B for ATL, 30 March 2016 to 30 March 2020. The split is not reported.
- **Model:** CG3D (CNN-GRU branch + 3D-CNN branch), MC dropout.
- **Accuracy:** MAE 0.1776, RMSE 0.2626 (no dropout); 0.1406 / 0.2231 with MC dropout. Units are not stated.
- **Takeaway:** included as a cautionary example. Without units and a stated split, the scores cannot be compared or trusted.

### C4. Guo et al. 2024: FlightBERT++, a non-autoregressive multi-horizon transformer
- **Citation:** Dongyue Guo, Zheng Zhang, Zhen Yan, Jianwei Zhang, Hongyu Yang, Yi Lin. "FlightBERT++: A Non-autoregressive Multi-Horizon Flight Trajectory Prediction Framework." *Proc. AAAI Conference on Artificial Intelligence* 38, 2024. Extended version: arXiv:2305.01658.
- **Link:** https://arxiv.org/html/2305.01658v4
- **Data:** Chinese ATC system, 19–27 February 2021, 20 s sampling, 8,643 trajectories. **Split by day:** 7 train, 1 validation, 1 test. Observe 9 points (3 min); predict up to 15 points (5 min).
- **Features:** lon, lat, altitude, 3 velocity components, encoded as binary/Gray codes.
- **Model:** a transformer encoder-decoder predicting deltas for all horizons at once.
- **Accuracy (mean deviation error, km):** horizon 15: FlightBERT++ 1.54, FlightBERT 2.71, LSTM 3.38; horizon 1: 0.22 / 0.44 / 0.91.
- **Takeaway:** predicting differences (deltas) rather than absolute positions, and splitting by day, are good habits. For destination, the analogue is features relative to each candidate airport.

### C5. Patrikar, Moon, Oh & Scherer 2021/22: TrajAir dataset and TrajAirNet
- **Citation:** Jay Patrikar, Brady Moon, Jean Oh, Sebastian Scherer. "Predicting Like A Pilot: Dataset and Method to Predict Socially-Aware Aircraft Trajectories in Non-Towered Terminal Airspace." arXiv:2109.15158 (v2 2022).
- **Link:** https://arxiv.org/pdf/2109.15158
- **Data:** TrajAir: 111 days of ADS-B around Pittsburgh-Butler (KBTP), September 2020 to April 2021, with METAR wind. Evaluated on four 7-day subsets from different months.
- **Model:** TCN encoder, wind CNN, graph attention network (GAT) across aircraft, CVAE multi-future decoder.
- **Accuracy (ADE/FDE km, best of 5, 7Days-1):** TrajAirNet 0.73/1.42; Social-STGCNN 1.19/2.35; transformer 1.58/3.85; constant velocity 1.79/4.08; nearest neighbour 3.13/2.70.
- **Takeaway:** constant velocity and nearest neighbour are the standard sanity baselines. Graph attention lets each aircraft "see" its neighbours.

### C6. Yin et al. 2023: context-aware trajectory prediction with diffusion models
- **Citation:** Yifang Yin, Sheng Zhang, Yicheng Zhang, Yi Zhang, Shili Xiang. "Context-aware Aircraft Trajectory Prediction with Diffusion Models." 2023 IEEE 26th Int. Conf. on Intelligent Transportation Systems (ITSC), 2023. DOI 10.1109/ITSC57777.2023.10422124.
- **Link:** https://oar.a-star.edu.sg/storage/6/6rmmxyv760/itsc-2023-diffusion.pdf
- **Data:** Changi arrivals, 1–7 December 2019, 5 s sampling. **Split by day:** 1–6 December train (3,103), 7 December test (521). Input 16 s, output 2 min.
- **Features:** 3-D position relative to the airport; context: scheduled landing runway and a noisy estimated time-to-landing.
- **Model:** Trajectron++ encoder and a transformer diffusion decoder.
- **Accuracy (3-D, best of 5, average ADE/FDE; units not stated):** proposed 0.528/1.003; without context 0.562/1.074; MID 0.668/1.421; TrajAirNet 0.913/1.894; nearest neighbour 1.328/2.618; constant velocity 1.698/4.068.
- **Takeaway:** absolute position relative to the airport, plus runway context, beats relative-motion-only models. Generative models are the frontier, but not where a first model should start.

### C7. Krauth et al. 2023: deep generative modelling of TMA trajectories (TCVAE)
- **Citation:** Timothé Krauth, Adrien Lafage, Jérôme Morio, Xavier Olive, Manuel Waltert. "Deep generative modelling of aircraft trajectories in terminal maneuvering areas." *Machine Learning with Applications* 11:100446, 2023. DOI 10.1016/j.mlwa.2022.100446.
- **Link:** https://srv-clst-301-data66.zhaw.ch/bitstream/11475/26907/3/2023_Krauth-etal_Deep-generative-modelling-of-aircraft-trajectories.pdf
- **Data:** OpenSky, Zurich (LSZH) runway 14 landings, October–November 2019, 14,000 trajectories, 200 points each.
- **Model:** temporal-convolutional VAE with a VampPrior.
- **Accuracy:** e-distance (observed vs synthetic) 0.0103 for TCVAE+VampPrior vs 0.0590 for a 24-component Gaussian mixture vs 0.9265 for a fully connected VAE.
- **Takeaway:** a generation (not prediction) paper, useful for synthetic data augmentation of rare destinations. Not a first step.

### C8. Figuet, Krauth & Barry 2026: generative short-term prediction with conditional flow matching
- **Citation:** Benoit Figuet, Timothé Krauth, Steve Barry. "Generative Short-Term Aircraft Trajectory Prediction with Conditional Flow Matching." *Journal of Open Aviation Science* 4(2), 2026. DOI 10.59490/joas.2026.8468.
- **Link:** https://journals.open.tudelft.nl/joas/article/download/8468/6508?inline=1
- **Data:** one month of OpenSky ADS-B above FL195 in Swiss airspace, 1 Hz. 1,000,000 training pairs; 200,000 each for validation and test; **split at flight level to prevent leakage**.
- **Model:** transformer encoder-decoder trained with conditional flow matching.
- **Accuracy (60 s horizon):** "the CFM model achieves a 3D MAE of 220 m, compared with about 320 m for the CV baseline"; RMSE about 500 m vs just below 800 m.
- **Takeaway:** even a state-of-the-art generative model improves on constant velocity by about 30–40% at 60 s. Simple kinematics are a strong baseline at short horizons.

### C9. Yoon & Lee 2025: MAIFormer, a multi-agent inverted transformer
- **Citation:** Seokbin Yoon, Keumjin Lee. "Multi-Agent Inverted Transformer for Flight Trajectory Prediction." arXiv:2509.21004, 2025.
- **Link:** https://arxiv.org/html/2509.21004v2
- **Data:** FlightRadar24 ADS-B, Incheon arrivals within 70 NM, January–May 2023, 509,389 traffic scenes. **Chronological** split 8:1:1. 2 min in, 2 min out.
- **Model:** encoder-only transformer with per-aircraft variate attention and agent attention.
- **Accuracy (20 steps = 2 min; MAE lat°, lon°, alt ft):** MAIFormer 0.0037 / 0.0047 / 164.18; AgentFormer 0.0039 / 0.0054 / 219.37; Social-LSTM 0.0048 / 0.0055 / 256.91; FlightBERT++ 0.0052 / 0.0059 / 287.83; Transformer 0.0069 / 0.0080 / 319.57.
- **Takeaway:** in busy terminal airspace, modelling neighbouring aircraft helps. Your sweeps contain all aircraft at a moment, so this is possible later.

### C10. Wu et al. 2024: FlightPatchNet
- **Citation:** Lan Wu, Xuebin Wang, Ruijuan Chu, Guangyi Liu, Yingchun Chen, Jing Zhang, Linyu Wang. "FlightPatchNet: Multi-Scale Patch Network with Differential Coding for Flight Trajectory Prediction." arXiv:2405.16200, 2024.
- **Link:** https://arxiv.org/pdf/2405.16200
- **Data:** OpenSky ADS-B 2020–2022, 274,605 trajectories of 100 points at 10 s. Random split 8:1:1.
- **Model:** multi-scale patch mixer with temporal attention and an ensemble of MLP heads.
- **Accuracy (T = 15, MAE):** lon 0.00966°, lat 0.00678° (FlightBERT++ 0.01187°, 0.01048°; LSTM 0.03132°, 0.03717°). Altitude MAE: FlightBERT++ 78.46 m beats FlightPatchNet 123.97 m. *Note: the LSTM row lists altitude MAE 882.86 above RMSE 768.45, which is impossible (MAE ≤ RMSE); treat the table with care.*
- **Takeaway:** shows why tables need checking. Simple sanity checks catch errors in published results.

### C11. Luo & Zhou 2025: large language models for flight trajectory prediction
- **Citation:** Kaiwei Luo, Jiliu Zhou. "Large Language Models for Single-Step and Multi-Step Flight Trajectory Prediction." arXiv:2501.17459, 2025.
- **Link:** https://arxiv.org/html/2501.17459v1
- **Data:** ADS-B for CAN, PEK and PVG, aggregated to 1-minute steps. The split is not reported.
- **Model:** 8 open LLMs (7–9B) fine-tuned with LoRA; baselines LSTM, BiLSTM, transformer.
- **Accuracy (1 step, MAE lon°/lat°/alt m):** LLaMA-3.1-8B 0.0053 / 0.0046 / 23.22; LSTM 0.0065 / 0.0060 / 27.15. Latency 1.0585 s vs 0.0006 s. The authors call LLM latency "severe and unacceptable" for real time. Cases with severe deviations were excluded from the scores.
- **Takeaway:** about 20% lower error for about 1,000× the inference time. Not worth it for a phone app.

---

## D. Route and destination context (priors)

### D1. Marcos, García-Cantú & Herranz 2018: ML for air traffic route choice
- **Citation:** Rodrigo Marcos, Oliva García-Cantú, Ricardo Herranz. "A Machine Learning Approach to Air Traffic Route Choice Modelling." arXiv:1802.06588, 2018.
- **Link:** https://www.arxiv.org/pdf/1802.06588
- **Data:** EUROCONTROL DDR flown trajectories and CRCO charges for three airport pairs (Canary Islands–London, Istanbul–Paris, Amsterdam–Milan). Train early 2016 (random 70/30 for validation); test early 2015 (a different year).
- **Features:** route length vs great circle, route charges, rate of regulated flights, airline cost segment and arrival time.
- **Model:** multinomial logit and a decision tree.
- **Accuracy (Pearson r of predicted vs actual flights per route, test):** Canary Islands–London logit 0.9982 vs null model 0.9894; Istanbul–Paris 0.9588 vs −0.3479; Amsterdam–Milan tree 0.9917 vs 0.9830.
- **Takeaway:** a "null model" (historical shares) is often nearly as good as the ML model. Always report the historical-frequency baseline next to your model.

### D2. Gilbert et al. 2026: strategic flight route prediction with transformers (Aireon white paper; not peer reviewed)
- **Citation:** Kendall Gilbert, Giuseppe Sirigu, John Dolan, Joseph Canlas, Michael A. Garcia. "Strategic flight route prediction for air traffic management using transformers." Aireon LLC white paper, April 2026.
- **Link:** https://aireon.com/wp-content/uploads/2026/04/White-Paper_Strategic-Flight-Route-Prediction.pdf
- **Data:** Aireon space-based ADS-B, 1 April to 31 July 2025: nearly 6 M commercial flights, 60 airlines, 2,696 airports; test set of nearly 500,000 held-out flights.
- **Features:** target address, target ID (callsign), departure time, aircraft type, start position (H3 cell). No flight plans.
- **Model:** decoder-only transformer generating the departure airport, the sequence of flight information regions (FIRs) and the destination airport as tokens.
- **Accuracy:** test accuracy 92.12%, sequence accuracy 70.12%. *Note: this accuracy covers all generated tokens (departure airport, FIRs, destination), not destination alone.*
- **Takeaway:** callsign, aircraft type, time and start position alone carry most of the route information because airline schedules repeat. Your `flight_no` and `airline` columns may be the strongest features, but only when the same flight number appears in training. That needs more than three days of recordings.

---

## Synthesis for the Flight Timer destination model

### 1. Which features matter most
1. **Position and direction relative to each candidate airport.** Every destination paper uses position plus heading (A1, A3, A4). The Bayesian "efficiency" idea (A5) turns this into a per-candidate score: is the plane closing on this airport? For you: bearing from the plane to each candidate minus `track_avg5` (as sin/cos), distance to each candidate, and the closing rate.
2. **Vertical profile.** Altitude and vertical rate say how close the landing is. In B13, altitude and speed correlated most strongly with the predicted ETA variance, and weather barely did. Learn the plausible distance for a given altitude and descent rate from your own data (plot `t_to_land_min` vs `alt_ft`, as DATA.md suggests), then use it to rule out candidates that are too far or too close.
3. **Airline and route priors.** Airline, flight number and origin are strong when routes repeat (A4's departure port; D2's callsign and type; B1 and B3 use airline). Use `airlines.csv` hubs as a prior. Embed airline as a category (A2's embeddings). Treat `flight_no` with care: with 3 recording days, few flight numbers repeat across the train and test planes.
4. **Aircraft type.** It bounds range and rules out short runways (A1 uses type and category). `aircraft.csv` supports a "remaining range vs distance to candidate" feature.
5. **Context features (weather, traffic)** help ETA near the airport (B4, B5, B12) but are second-order for destination. Skip them in a first model.

### 2. Baselines that are hard to beat (build these first)
- **Majority class** and **historical frequency per airline** (D1's null model).
- **Nearest big airport roughly ahead** (DATA.md step 2), scored by top-1 and top-5. Improve it with a descent filter: if descending, prefer near candidates.
- **k-nearest neighbour over training rows** (A3): find the most similar training snapshot (3-D unit position, sin/cos track, altitude) and return its label. Expect this to be strong on repeated routes and weak on unseen ones.
- **Prior × likelihood** (A5): airline hub share × heading alignment × distance-vs-altitude plausibility. Interpretable and cheap to run on the phone.
- **Gradient-boosted trees** (LightGBM/XGBoost) on your tabular row. Boosting beat an LSTM in B1 and was within about 7% of a transformer in B6. In B2 and B3, LSTMs reading a sequence of past fixes beat single-snapshot GBMs by about 24–28% in MAE (264.59 → 200.06 s; 220.45 → 159.24 s). The gain came from the history, not from the network type, so give the trees history features (your 5-minute columns) before moving to a sequence model. For WHEN later: start from distance divided by ground speed, or the route-based time, and learn the residual (B7, B8, B10).
- For trajectories, **constant velocity** is the floor every network is compared with (C5, C6, C8).

### 3. Pitfalls, tied to this data set
- **Leakage across rows of one flight.** Fixes every ~75 s give dozens of near-identical rows per plane. Random row splits inflate scores. B14's 6 s landing-time MAE and A4's 97% are what this looks like. You already split by aircraft (`hex`); keep doing it, and keep any feature that uses other rows (for example `fleet_seen`) computed from train only.
- **Time leakage and drift.** The best papers split by time (B7, B13 with a 2-day purge gap, C4, C6 by day). B3 lost about 25% of accuracy on the next month, and B13's uncertainty collapsed out of season. Your test block is the last part of 12 December, in the same hours as the training data, so live accuracy will be lower. Record more days, and keep a later-date test set that you touch once.
- **Hour-of-day leakage.** Your recordings cover only US night / European morning windows on 2–3 days. Hour-of-day would mostly encode which recording block a row came from and the overnight cargo flows (MEM, SDF, CVG). That fits the train set without generalizing. Leave hour out until you have recordings across the whole day.
- **Long tail and imbalance.** 450 classes; 79 with 20 rows or fewer. A1 handled this by clustering destinations (150 clusters) and using balanced class weights with weighted F1. For you:
  - report top-1, top-5, per-flight accuracy and macro accuracy;
  - try "top N + other" or grouping into metro areas (CVG/LUK, the London, New York and LA airports);
  - report the distance error in NM, as A2 does with Haversine distance.
- **Many rows per flight distort metrics.** Long flights contribute more rows. Also report per-flight scores: accuracy at fixed times before landing, each flight weighted equally.
- **Evaluate by time-to-landing bucket.** Every ETA paper does this (B2, B9, B15; A1 uses 5-minute buckets). Use `t_to_land_min` only for slicing (for example 90/60/30/10 min). Never use it as a feature.
- **Label noise and selection bias.** Like A1 (labels from altitude thresholds), your labels come from a landing detector: neighbouring airports get swapped, and only flights seen landing are included. Far-from-landing rows and oceanic flights are under-represented. This means test accuracy at 90+ minutes is less reliable than at 30 minutes.
- **Unchecked numbers.** Several papers have internal inconsistencies (B2, B3, B6, C10). Report your own numbers from one script, with the split and the metric stated next to each number.

### 4. Suggested next steps

Standard:
1. Build the frequency baseline, the "nearest big airport ahead" baseline and a kNN baseline; score them on val by top-1, top-5 and NM error, per 15-minute time-to-landing bucket.
2. Train LightGBM on the numeric features plus airline and aircraft type, with sin/cos headings and a few per-candidate features for the top ~50 airports.
3. Train a small MLP with airline and type embeddings and a softmax over airports (the A2 design); compare it with LightGBM on identical splits.

About 25% harder:
1. Turn the problem into candidate ranking: one row per (snapshot, candidate airport) with bearing error, distance, closing rate, range margin, runway length and hub prior, scored by a ranking model (A5's structure learned by boosting).
2. Add a sequence model over each plane's last N fixes (GRU or a small transformer) and test it against the 5-minute summary columns, split by aircraft and by recording day.
3. Output calibrated probabilities (temperature scaling) and check calibration per time bucket, as B13 does for ETA, so that the app can say how sure it is.
