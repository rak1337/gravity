//! gravity-core: a dependency-free engine for relativistic time dilation.
//!
//! Every clock rate is carried as ln(dτ/dt) so offsets from 1e-20 to 1 keep full precision.
//! The JSON protocol in [`protocol`] is the only interface the apps use.

// `!(x > 0.0)` is used on purpose: it rejects NaN along with out-of-range values.
#![allow(clippy::neg_cmp_op_on_partial_ord, clippy::too_many_arguments)]

pub mod bodies;
pub mod consts;
pub mod cosmo;
pub mod earth;
pub mod error;
pub mod frontiers;
pub mod galaxy;
pub mod geodesic;
pub mod gr;
pub mod horizon;
pub mod json;
pub mod kerr;
pub mod landmarks;
pub mod motion;
pub mod num;
pub mod protocol;
pub mod rays;
pub mod scenarios;
pub mod ship;
pub mod sights;
pub mod sr;
pub mod universe;
pub mod zoom;
